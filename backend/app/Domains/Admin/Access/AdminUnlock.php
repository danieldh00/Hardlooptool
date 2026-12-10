<?php

namespace App\Domains\Admin\Access;

use Illuminate\Contracts\Session\Session;
use Illuminate\Support\Carbon;

/**
 * "Unlocked" state of the token management in the session of the signed-in user: 30 minutes, ended by locking, by a
 * new password (the stored fingerprint no longer matches) and with the session itself.
 */
final class AdminUnlock
{
    private const KEY = 'admin.unlocked';

    public const MINUTES = 30;

    /**
     * Unlocks and returns until when (epoch ms).
     */
    public function open(Session $session, string $passwordHash): int
    {
        $until = Carbon::now()->addMinutes(self::MINUTES)->getTimestampMs();
        $session->put(self::KEY, ['until' => $until, 'fp' => $this->fingerprint($passwordHash)]);

        return $until;
    }

    public function close(Session $session): void
    {
        $session->forget(self::KEY);
    }

    /**
     * Until when the session is unlocked (epoch ms), or null.
     */
    public function until(Session $session, ?string $passwordHash): ?int
    {
        $state = $session->get(self::KEY);
        if ($passwordHash === null || ! is_array($state) || ! is_int($state['until'] ?? null) || ! is_string($state['fp'] ?? null)) {
            return null;
        }
        if (! hash_equals($this->fingerprint($passwordHash), $state['fp']) || $state['until'] <= Carbon::now()->getTimestampMs()) {
            return null;
        }

        return $state['until'];
    }

    private static function appKey(): string
    {
        $key = config('app.key');

        return is_string($key) ? $key : '';
    }

    private function fingerprint(string $passwordHash): string
    {
        return substr(hash_hmac('sha256', $passwordHash, self::appKey()), 0, 16);
    }
}
