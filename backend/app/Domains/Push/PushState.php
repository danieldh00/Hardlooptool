<?php

namespace App\Domains\Push;

use App\Domains\Integrations\IntegrationStore;
use Illuminate\Support\Facades\Cache;
use Minishlink\WebPush\VAPID;

/**
 * VAPID keys, preferences and what was already sent, encrypted in one integrations row (key `push`).
 * Every change runs under a lock so the minute tick and a settings change never overwrite each other.
 * The VAPID keys are created on first use; the private key never leaves the server.
 */
final class PushState
{
    public function __construct(private readonly IntegrationStore $store) {}

    /**
     * Applies $change to the current state under the lock, stores the result and returns it.
     *
     * @param  callable(array{vapid: array{publicKey: string, privateKey: string}, prefs: array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}, sent: array<string, mixed>}): array{vapid: array{publicKey: string, privateKey: string}, prefs: array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}, sent: array<string, mixed>}  $change
     * @return array{vapid: array{publicKey: string, privateKey: string}, prefs: array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}, sent: array<string, mixed>}
     */
    public function update(callable $change): array
    {
        $lock = Cache::lock('push-state', 30);
        $lock->block(10);
        try {
            $next = $change($this->load());
            $this->store->put('push', $next);

            return $next;
        } finally {
            $lock->release();
        }
    }

    /**
     * @return array{vapid: array{publicKey: string, privateKey: string}, prefs: array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}, sent: array<string, mixed>}
     */
    public function read(): array
    {
        return $this->update(static fn (array $state): array => $state);
    }

    /**
     * @return array{vapid: array{publicKey: string, privateKey: string}, prefs: array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}, sent: array<string, mixed>}
     */
    private function load(): array
    {
        $data = $this->store->get('push') ?? [];
        $vapid = $data['vapid'] ?? null;
        $public = is_array($vapid) ? ($vapid['publicKey'] ?? null) : null;
        $private = is_array($vapid) ? ($vapid['privateKey'] ?? null) : null;
        if (! is_string($public) || ! is_string($private)) {
            $keys = VAPID::createVapidKeys();
            $public = $keys['publicKey'] ?? null;
            $private = $keys['privateKey'] ?? null;
            if (! is_string($public) || ! is_string($private)) {
                throw new \RuntimeException('VAPID keys could not be created.');
            }
        }
        $prefs = $data['prefs'] ?? null;
        $sent = $data['sent'] ?? null;
        $state = [
            'vapid' => ['publicKey' => $public, 'privateKey' => $private],
            'prefs' => PushPrefs::clean(is_array($prefs) ? $prefs : null),
            'sent' => is_array($sent) ? array_filter($sent, 'is_string', ARRAY_FILTER_USE_KEY) : [],
        ];
        if (! is_string(is_array($vapid) ? ($vapid['publicKey'] ?? null) : null)) {
            $this->store->put('push', $state);
        }

        return $state;
    }
}
