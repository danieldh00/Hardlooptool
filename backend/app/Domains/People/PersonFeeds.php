<?php

namespace App\Domains\People;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The feed of an account: a secret token with which an iPhone delivers what an Apple Watch measured. The workouts belong to the
 * account that made the feed, or to the receiver it chose.
 */
final class PersonFeeds
{
    private const TOKEN = '/^watch_[A-Za-z0-9]{40}$/';

    /**
     * `people` are the accounts to choose the receiver from, `other` is the receiver when that is not this account, and `senders`
     * are the others whose feed delivers to this account.
     *
     * @return array{active: bool, shared: bool, receiver: string, people: list<array{id: mixed, name: mixed}>, other: array{name: mixed, shared: bool, athlete: mixed, birthYear: mixed}|null, senders: list<mixed>, lastReceivedAt: string|null, lastResult: string|null}
     */
    public function status(string $userId): array
    {
        $row = DB::table('person_feeds')->where('user_id', $userId)->first(['token_hash', 'shared', 'receiver_id', 'last_received_at', 'last_result']);
        $people = DB::table('users')->orderBy('created_at')->orderBy('id')->get(['id', 'name']);
        $senders = DB::table('person_feeds')->join('users', 'users.id', '=', 'person_feeds.user_id')->where('receiver_id', $userId)->where('user_id', '!=', $userId)->whereNotNull('token_hash')->orderBy('name')->pluck('name');

        return [
            'active' => $row?->token_hash !== null,
            'shared' => $row !== null && (bool) $row->shared,
            'receiver' => is_string($row?->receiver_id) ? $row->receiver_id : $userId,
            'people' => array_values($people->map(static fn (\stdClass $person): array => ['id' => $person->id, 'name' => $person->name])->all()),
            'other' => $this->other($userId),
            'senders' => array_values($senders->all()),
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

    /**
     * Chooses whose workouts come in from now on. The phone keeps sending its latest workout, so what was done before stays out.
     * A person without workouts starts sharing with this choice, so nobody has to sign in as that person. Whoever already has
     * workouts keeps the own choice, so private ones do not become visible and switching it off is final.
     */
    public function deliverTo(string $userId, string $receiverId): void
    {
        $receiver = $receiverId === $userId ? null : $receiverId;
        DB::transaction(function () use ($userId, $receiver): void {
            DB::table('person_feeds')->insertOrIgnore(['id' => (string) Str::uuid(), 'user_id' => $userId, 'starts_at' => now()]);
            $changed = DB::table('person_feeds')->where('user_id', $userId)->whereRaw('receiver_id is distinct from ?::uuid', [$receiver])->update(['receiver_id' => $receiver, 'starts_at' => now()]);
            if ($changed > 0 && $receiver !== null && DB::table('person_workouts')->where('user_id', $receiver)->doesntExist()) {
                $this->share($receiver, true);
            }
        });
    }

    /**
     * The other account this feed delivers to, or null when the workouts are the maker's own.
     *
     * @return array{name: mixed, shared: bool, athlete: mixed, birthYear: mixed}|null
     */
    public function other(string $userId): ?array
    {
        $row = DB::table('person_feeds as mine')->join('users', 'users.id', '=', 'mine.receiver_id')->leftJoin('person_feeds as theirs', 'theirs.user_id', '=', 'users.id')
            ->where('mine.user_id', $userId)->first(['users.name', 'users.athlete', 'users.birth_year', 'theirs.shared']);

        return $row === null ? null : ['name' => $row->name, 'shared' => (bool) $row->shared, 'athlete' => $row->athlete, 'birthYear' => $row->birth_year];
    }

    /** Fills in what is needed to draw and judge the workouts of the other person. */
    public function describeOther(string $userId, ?string $athlete, ?int $birthYear): void
    {
        DB::table('users')->whereIn('id', DB::table('person_feeds')->where('user_id', $userId)->select('receiver_id'))
            ->update(['athlete' => $athlete, 'birth_year' => $birthYear, 'updated_at' => now()]);
    }

    /** Switches the feed off. What came in stays. Switching it on later starts afresh, so what others do meanwhile stays out. */
    public function remove(string $userId): void
    {
        DB::table('person_feeds')->where('user_id', $userId)->update(['token_hash' => null]);
    }

    /**
     * The account that made the feed of a token and the one its workouts belong to, or null.
     *
     * @return array{userId: string, receiverId: string, startsAt: CarbonImmutable}|null
     */
    public function authenticate(mixed $token): ?array
    {
        $token = is_string($token) ? trim($token) : '';
        if (preg_match(self::TOKEN, $token) !== 1) {
            return null;
        }
        $row = DB::table('person_feeds')->where('token_hash', hash('sha256', $token))->first(['user_id', 'receiver_id', 'starts_at']);

        return $row !== null && is_string($row->user_id) && is_string($row->starts_at)
            ? ['userId' => $row->user_id, 'receiverId' => is_string($row->receiver_id) ? $row->receiver_id : $row->user_id, 'startsAt' => CarbonImmutable::parse($row->starts_at)]
            : null;
    }

    /** What the last delivery came to, in words for the settings screen: the shortcut on the phone shows nothing itself. */
    public function received(string $userId, string $result): void
    {
        DB::table('person_feeds')->where('user_id', $userId)->update(['last_received_at' => now(), 'last_result' => mb_substr($result, 0, 200)]);
    }
}
