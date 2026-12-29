<?php

namespace App\Domains\Integrations;

use App\Support\Sync\RecordMeta;

/** When a connection last worked and what went wrong since, for the settings screen. Messages are Dutch UI text without secrets. */
final class IntegrationHealth
{
    public function __construct(private readonly IntegrationStore $store) {}

    public function succeeded(string $provider): void
    {
        $this->store->put(self::key($provider), ['lastSync' => RecordMeta::nowMs(), 'lastError' => null]);
    }

    public function failed(string $provider, string $message): void
    {
        $this->store->put(self::key($provider), ['lastSync' => $this->get($provider)['lastSync'], 'lastError' => ['at' => RecordMeta::nowMs(), 'message' => $message]]);
    }

    /** After a new key: the old failure says nothing about it. */
    public function clearError(string $provider): void
    {
        $this->store->put(self::key($provider), ['lastSync' => $this->get($provider)['lastSync'], 'lastError' => null]);
    }

    public function forget(string $provider): void
    {
        $this->store->forget(self::key($provider));
    }

    /**
     * @return array{lastSync: int|null, lastError: array{at: int, message: string}|null}
     */
    public function get(string $provider): array
    {
        $state = $this->store->get(self::key($provider)) ?? [];
        $lastSync = $state['lastSync'] ?? null;
        $error = is_array($state['lastError'] ?? null) ? $state['lastError'] : [];
        $at = $error['at'] ?? null;
        $message = $error['message'] ?? null;

        return [
            'lastSync' => is_int($lastSync) ? $lastSync : null,
            'lastError' => is_int($at) && is_string($message) ? ['at' => $at, 'message' => $message] : null,
        ];
    }

    private static function key(string $provider): string
    {
        return $provider.'-health';
    }
}
