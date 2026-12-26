<?php

namespace App\Domains\People;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** The feed of an account: a secret token with which an iPhone delivers what the Apple Watch of that person measured. */
final class PersonFeeds
{
    private const TOKEN = '/^watch_[A-Za-z0-9]{40}$/';

    /**
     * @return array{active: bool, shared: bool, lastReceivedAt: string|null, lastResult: string|null}
     */
    public function status(string $userId): array
    {
        $row = DB::table('person_feeds')->where('user_id', $userId)->first(['token_hash', 'shared', 'last_received_at', 'last_result']);

        return [
            'active' => $row?->token_hash !== null,
            'shared' => $row !== null && (bool) $row->shared,
            'lastReceivedAt' => is_string($row?->last_received_at) ? CarbonImmutable::parse($row->last_received_at)->utc()->toIso8601String() : null,
            'lastResult' => is_string($row?->last_result) ? $row->last_result : null,
        ];
    }

    /** Switches the feed on, or replaces its token. The token is returned once; only its hash is stored. */
    public function create(string $userId): string
    {
        $token = 'watch_'.Str::random(40);
        // Replacing the token of a running feed keeps starts_at: what was measured in between still belongs to this person.
        $running = DB::table('person_feeds')->where('user_id', $userId)->whereNotNull('token_hash')->exists();
        DB::table('person_feeds')->upsert(
            [['id' => (string) Str::uuid(), 'user_id' => $userId, 'token_hash' => hash('sha256', $token), 'starts_at' => now()]],
            ['user_id'],
            $running ? ['token_hash'] : ['token_hash', 'starts_at'],
        );

        return $token;
    }

    public function share(string $userId, bool $shared): void
    {
        DB::table('person_feeds')->upsert(
            [['id' => (string) Str::uuid(), 'user_id' => $userId, 'starts_at' => now(), 'shared' => $shared]],
            ['user_id'],
            ['shared'],
        );
    }

    /** Switches the feed off. What came in stays. Switching it on later starts afresh, so what others do meanwhile stays out. */
    public function remove(string $userId): void
    {
        DB::table('person_feeds')->where('user_id', $userId)->update(['token_hash' => null]);
    }

    /**
     * The person a token belongs to, or null.
     *
     * @return array{userId: string, startsAt: CarbonImmutable}|null
     */
    public function authenticate(mixed $token): ?array
    {
        $token = is_string($token) ? trim($token) : '';
        if (preg_match(self::TOKEN, $token) !== 1) {
            return null;
        }
        $row = DB::table('person_feeds')->where('token_hash', hash('sha256', $token))->first(['user_id', 'starts_at']);

        return $row !== null && is_string($row->user_id) && is_string($row->starts_at)
            ? ['userId' => $row->user_id, 'startsAt' => CarbonImmutable::parse($row->starts_at)]
            : null;
    }

    /** What the last delivery came to, in words for the settings screen: the shortcut on the phone shows nothing itself. */
    public function received(string $userId, string $result): void
    {
        DB::table('person_feeds')->where('user_id', $userId)->update(['last_received_at' => now(), 'last_result' => mb_substr($result, 0, 200)]);
    }
}
