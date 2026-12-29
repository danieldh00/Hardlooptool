<?php

namespace App\Domains\Strava;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Activities\DuplicateActivities;
use App\Domains\Activities\HiddenActivities;
use App\Domains\Integrations\IntegrationHealth;
use App\Domains\Integrations\IntegrationLog;
use App\Support\Sync\RecordMeta;
use Illuminate\Support\Facades\Cache;

/**
 * Fetches activities of every sport, shoes and details from Strava into the activities collection. One Strava action at a time
 * (sync, detail, disconnect) through a cache lock, so two devices never refresh or overwrite each other.
 */
final class StravaSync
{
    /** Held by everything that stores and links activities, the Garmin import included. */
    public const LOCK = 'strava-action';

    /** A first connection fetches this many recent days first; the rest of the history follows through the backfill. */
    private const FIRST_IMPORT_DAYS = 30;

    private const MAX_PAGES = 10;

    /** Pages of 200 activities the backfill reads per sync (1 request each). */
    private const BACKFILL_PAGES = 5;

    /** Raise this when a new field comes from the activity list: the history is then read once more (2 = average cadence). */
    private const BACKFILL_VERSION = 2;

    /** Per sync at most this many activities get details (2 requests each); Strava allows 100 reads per 15 minutes. */
    private const DETAIL_BATCH = 8;

    private const BACKGROUND_DETAIL_BATCH = 20;

    /** No new details after this many seconds, so the sync stays within the job timeout and the lock. */
    private const DETAIL_SECONDS = 40;

    private const STREAM_KEYS = 'time,distance,heartrate,altitude,cadence,latlng';

    public function __construct(
        private readonly StravaClient $client,
        private readonly ActivityWriter $writer,
        private readonly IntegrationLog $log,
        private readonly AutoLinkService $autoLink,
        private readonly DuplicateActivities $duplicates,
        private readonly HiddenActivities $hidden,
        private readonly IntegrationHealth $health,
    ) {}

    /**
     * New activities, shoes and missing details. Only the background job also walks back through the history,
     * so "Nu ophalen" on the screen stays quick.
     *
     * @return array{imported: int, detailed: int, linked: int, lastSync: int, shoes: list<array<mixed, mixed>>}
     */
    public function sync(bool $background = false): array
    {
        try {
            $result = $this->run($background);
        } catch (StravaException $e) {
            // Waiting for another action is not a failure of the connection.
            if ($e->errorCode !== 'busy') {
                $this->health->failed('strava', $e->getMessage());
            }
            throw $e;
        }
        $this->health->succeeded('strava');

        return $result;
    }

    /**
     * @return array{imported: int, detailed: int, linked: int, lastSync: int, shoes: list<array<mixed, mixed>>}
     */
    private function run(bool $background): array
    {
        return $this->exclusive(function () use ($background): array {
            $tokens = $this->client->freshTokens();
            $startedAt = RecordMeta::nowMs();
            $lastSync = $tokens['lastSync'] ?? 0;
            $afterMs = is_numeric($lastSync) && (int) $lastSync > 0 ? (int) $lastSync - 7 * 86_400_000 : $startedAt - self::FIRST_IMPORT_DAYS * 86_400_000;
            $after = intdiv($afterMs, 1000);

            $imported = 0;
            for ($page = 1; $page <= self::MAX_PAGES; $page++) {
                $list = $this->client->get($tokens, '/athlete/activities', ['after' => $after, 'per_page' => 200, 'page' => $page]);
                if (! is_array($list) || $list === []) {
                    break;
                }
                $imported += $this->store(self::usable($list), $startedAt);
            }

            $progress = [];
            if ($background) {
                $backfill = $this->backfill($tokens, $after + 1, $startedAt);
                $imported += $backfill['imported'];
                $progress = ['backfillBefore' => $backfill['before'], 'backfillDone' => $backfill['done'], 'backfillVersion' => self::BACKFILL_VERSION];
            }

            $shoes = $this->shoes($tokens, $tokens['shoes'] ?? []);
            $this->client->mergeTokens(['lastSync' => $startedAt, 'shoes' => $shoes, ...$progress]);

            $detailed = 0;
            try {
                foreach ($this->writer->withoutDetail($background ? self::BACKGROUND_DETAIL_BATCH : self::DETAIL_BATCH) as $id) {
                    if ($this->client->quotaLow() || RecordMeta::nowMs() - $startedAt > self::DETAIL_SECONDS * 1000) {
                        break;
                    }
                    $this->fetchDetail($tokens, $id);
                    $detailed++;
                }
                foreach ($background ? $this->writer->withoutCalories(self::BACKGROUND_DETAIL_BATCH) : [] as $id) {
                    if ($this->client->quotaLow() || RecordMeta::nowMs() - $startedAt > self::DETAIL_SECONDS * 1000) {
                        break;
                    }
                    $this->fetchCalories($tokens, $id);
                }
            } catch (StravaException $e) {
                // Limit reached or Strava briefly away: the next sync continues.
                $this->log->write('strava', 'warn', 'Details ophalen gestopt: '.$e->getMessage());
            }

            // A new run is linked to the suggested training; a failure here never breaks the sync.
            $linked = 0;
            try {
                $linked = $this->autoLink->run();
            } catch (\Throwable $e) {
                $this->log->write('strava', 'warn', 'Na de sync: automatisch koppelen mislukt ('.get_class($e).').');
            }

            $this->log->write('strava', 'info', "Sync klaar: {$imported} activiteiten, {$detailed} met details.");

            return ['imported' => $imported, 'detailed' => $detailed, 'linked' => $linked, 'lastSync' => $startedAt, 'shoes' => $shoes];
        });
    }

    /** True while old activities are still to be fetched or still lack laps, streams or calories. */
    public function pending(): bool
    {
        $tokens = $this->client->tokens();
        if ($tokens === null) {
            return false;
        }

        return ! self::backfillDone($tokens) || $this->writer->withoutDetail(1) !== [] || $this->writer->withoutCalories(1) !== [];
    }

    /** Whether the whole Strava history was read, so nothing old is missing. */
    public function historyDone(): bool
    {
        return self::backfillDone($this->client->tokens() ?? []);
    }

    /**
     * Walks back in time through the whole Strava history in batches, resuming at the stored cursor
     * (`backfillBefore`, epoch seconds). Existing activities are updated in place, so nothing is stored twice.
     *
     * @param  array<mixed, mixed>  $tokens
     * @return array{imported: int, before: int, done: bool}
     */
    private function backfill(array $tokens, int $startBefore, int $stamp): array
    {
        $resume = ($tokens['backfillVersion'] ?? null) === self::BACKFILL_VERSION && is_numeric($tokens['backfillBefore'] ?? null);
        $before = $resume ? (int) $tokens['backfillBefore'] : $startBefore;
        $done = self::backfillDone($tokens);
        $imported = 0;
        try {
            for ($batch = 0; $batch < self::BACKFILL_PAGES && ! $done; $batch++) {
                $list = $this->client->get($tokens, '/athlete/activities', ['before' => $before, 'per_page' => 200]);
                $activities = self::usable($list);
                // Strava may return short pages before the end: only an empty page means that the history is complete.
                if ($activities === []) {
                    $done = true;
                    break;
                }
                $imported += $this->store($activities, $stamp);
                $before = min(array_map(self::startSeconds(...), $activities));
            }
        } catch (StravaException $e) {
            // Limit reached or Strava briefly away: the next sync continues at the stored cursor.
            $this->log->write('strava', 'warn', 'Oude activiteiten ophalen gestopt: '.$e->getMessage());
        }

        return ['imported' => $imported, 'before' => $before, 'done' => $done];
    }

    /**
     * @param  array<mixed, mixed>  $tokens
     */
    private static function backfillDone(array $tokens): bool
    {
        return ($tokens['backfillDone'] ?? false) === true && ($tokens['backfillVersion'] ?? null) === self::BACKFILL_VERSION;
    }

    /**
     * The activities of a page that have a valid start time.
     *
     * @return list<array<mixed, mixed>>
     */
    private static function usable(mixed $list): array
    {
        $out = [];
        foreach (is_array($list) ? $list : [] as $activity) {
            if (is_array($activity) && self::startSeconds($activity) > 0) {
                $out[] = $activity;
            }
        }

        return $out;
    }

    /**
     * @param  array<mixed, mixed>  $activity
     */
    private static function startSeconds(array $activity): int
    {
        return is_string($activity['start_date'] ?? null) ? (int) strtotime($activity['start_date']) : 0;
    }

    /**
     * Laps and per-second data of one activity for the analysis screen; fetched from Strava when not stored yet.
     *
     * @return array{activity: array<mixed, mixed>, streams: array<mixed, mixed>|null}|null null when unknown
     */
    public function detail(string $id): ?array
    {
        $existing = $this->writer->existing([$id])[$id] ?? null;
        if ($existing === null || $existing['deleted']) {
            return null;
        }
        $stream = $this->writer->stream($id);
        // Streams stored before GPS was kept have no `ll` key: fetch them once more (null = fetched, no GPS).
        $needsGps = $stream !== null && ! array_key_exists('ll', $stream);
        if (($stream !== null && ! $needsGps) || $existing['detail'] === 'none' || in_array($existing['source'], ['health', 'garmin'], true)) {
            return ['activity' => $this->activity($id), 'streams' => $stream];
        }

        try {
            return $this->exclusive(function () use ($id): array {
                $this->fetchDetail($this->client->freshTokens(), $id);

                return ['activity' => $this->activity($id), 'streams' => $this->writer->stream($id)];
            });
        } catch (StravaException $e) {
            // The stored analysis stays usable without the GPS track; the next open tries again.
            if ($needsGps) {
                return ['activity' => $this->activity($id), 'streams' => $stream];
            }
            throw $e;
        }
    }

    /**
     * @param  list<array<mixed, mixed>>  $runs
     */
    private function store(array $runs, int $stamp): int
    {
        if ($runs === []) {
            return 0;
        }
        $ids = array_map(static fn (array $a): string => 'strava-'.(is_scalar($a['id'] ?? null) ? (string) $a['id'] : ''), $runs);
        $existing = $this->writer->existing($ids);
        $stored = $this->writer->starts();
        $hidden = $this->hidden->all();
        $records = [];
        foreach ($runs as $index => $a) {
            $id = $ids[$index];
            $record = [
                'id' => $id,
                'updatedAt' => $stamp,
                'name' => $a['name'] ?? null,
                'sport' => $a['sport_type'] ?? $a['type'] ?? null,
                'startedAt' => is_string($a['start_date'] ?? null) ? (int) (strtotime($a['start_date']) * 1000) : 0,
                'distance' => $a['distance'] ?? null,
                'movingTime' => $a['moving_time'] ?? null,
                'elapsedTime' => $a['elapsed_time'] ?? null,
                'elevation' => $a['total_elevation_gain'] ?? null,
                'avgHr' => $a['average_heartrate'] ?? null,
                'maxHr' => $a['max_heartrate'] ?? null,
                'avgCadence' => $a['average_cadence'] ?? null,
                'gearId' => $a['gear_id'] ?? null,
            ];
            $known = $existing[$id] ?? null;
            if ($known !== null) {
                $record['updatedAt'] = max($stamp, $known['updatedAt'] + 1);
                // Measured by the watch and added by GarminActivities; Strava does not have them.
                $record['metrics'] = $known['metrics'];
                if (! $known['deleted'] && $known['detail'] !== null) {
                    $record += ['laps' => $known['laps'], 'bestEfforts' => $known['bestEfforts'], 'detail' => $known['detail'], 'description' => $known['description'], 'calories' => $known['calories']];
                }
            }
            // The Garmin recording of this training is already there and stays, or the user hid this training.
            $start = DuplicateActivities::start($record);
            if (($known === null || $known['deleted']) && (DuplicateActivities::isHidden($start, $hidden) || DuplicateActivities::isHeldBy('garmin', $start, $stored))) {
                continue;
            }
            $records[] = $record;
        }
        $this->writer->write($records);
        $this->duplicates->resolve();

        return count($records);
    }

    /**
     * @param  array<mixed, mixed>  $tokens
     * @return list<array<mixed, mixed>>
     */
    private function shoes(array $tokens, mixed $previous): array
    {
        try {
            $athlete = $this->client->get($tokens, '/athlete');
        } catch (StravaException $e) {
            $this->log->write('strava', 'warn', 'Schoenen ophalen mislukt: '.$e->getMessage());

            return is_array($previous) ? array_values(array_filter($previous, 'is_array')) : [];
        }
        $shoes = is_array($athlete) && is_array($athlete['shoes'] ?? null) ? $athlete['shoes'] : [];
        $out = [];
        foreach ($shoes as $shoe) {
            if (! is_array($shoe)) {
                continue;
            }
            $name = $shoe['name'] ?? $shoe['nickname'] ?? null;
            $out[] = [
                'id' => $shoe['id'] ?? null,
                'name' => is_string($name) && $name !== '' ? $name : 'Schoen',
                'distance' => is_numeric($shoe['distance'] ?? null) ? (int) round((float) $shoe['distance']) : 0,
                'primary' => (bool) ($shoe['primary'] ?? false),
                'retired' => (bool) ($shoe['retired'] ?? false),
            ];
        }

        return $out;
    }

    /**
     * Fetches laps and streams of one activity and stores them, with the best efforts in the activity record.
     *
     * @param  array<mixed, mixed>  $tokens
     */
    private function fetchDetail(array $tokens, string $id): void
    {
        $sid = preg_replace('/^strava-/', '', $id) ?? '';
        if (preg_match('/^\d{1,20}$/', $sid) !== 1) {
            throw new StravaException('Geen Strava-activiteit', 400, 'invalid_request');
        }
        $raw = $this->client->get($tokens, "/activities/{$sid}/streams", ['keys' => self::STREAM_KEYS, 'key_by_type' => 'true'], allow404: true);
        $streams = is_array($raw) ? StreamAnalysis::compact($raw) : null;
        $stored = $this->writer->stream($id);
        if ($streams === null && $stored !== null) {
            // No longer available at Strava: keep what is stored and mark the GPS track as looked up.
            $this->writer->putStream($id, $stored + ['ll' => null]);

            return;
        }
        $full = $this->client->get($tokens, "/activities/{$sid}", allow404: true);
        $laps = null;
        if (is_array($full) && is_array($full['laps'] ?? null) && count($full['laps']) > 1) {
            $laps = StreamAnalysis::laps(array_values($full['laps']), $streams);
        }
        if ($streams !== null) {
            $this->writer->putStream($id, $streams);
        }
        $known = $this->writer->existing([$id])[$id] ?? null;
        $record = $this->activity($id);
        $this->writer->write([[
            ...$record,
            'updatedAt' => max(RecordMeta::nowMs(), ($known['updatedAt'] ?? 0) + 1),
            'laps' => $laps,
            'bestEfforts' => $streams !== null ? StreamAnalysis::bestEfforts($streams) : null,
            'description' => is_array($full) && is_string($full['description'] ?? null) ? $full['description'] : ($known['description'] ?? null),
            'calories' => self::calories($full),
            'detail' => $streams !== null ? 'ok' : 'none',
        ]]);
    }

    /**
     * Only the calories, for an activity whose details were stored before they were kept (1 request).
     *
     * @param  array<mixed, mixed>  $tokens
     */
    private function fetchCalories(array $tokens, string $id): void
    {
        $sid = preg_replace('/^strava-/', '', $id) ?? '';
        $full = preg_match('/^\d{1,20}$/', $sid) === 1 ? $this->client->get($tokens, "/activities/{$sid}", allow404: true) : null;
        $known = $this->writer->existing([$id])[$id] ?? null;
        $this->writer->write([[
            ...$this->activity($id),
            'updatedAt' => max(RecordMeta::nowMs(), ($known['updatedAt'] ?? 0) + 1),
            'calories' => self::calories($full),
        ]]);
    }

    /** Calories of a detailed activity; 0 when Strava has none, so it is not asked again. */
    private static function calories(mixed $full): int
    {
        $value = is_array($full) ? ($full['calories'] ?? null) : null;

        return is_numeric($value) && $value > 0 ? (int) round((float) $value) : 0;
    }

    /**
     * @return array<string, mixed>
     */
    private function activity(string $id): array
    {
        return $this->writer->record($id) ?? throw new StravaException('Loopje niet gevonden', 404, 'not_found');
    }

    /**
     * @template T
     *
     * @param  callable(): T  $work
     * @return T
     */
    private function exclusive(callable $work): mixed
    {
        $lock = Cache::lock(self::LOCK, 120);
        if (! $lock->block(10)) {
            throw new StravaException('Er loopt al een Strava-actie', 409, 'busy');
        }
        try {
            return $work();
        } finally {
            $lock->release();
        }
    }
}
