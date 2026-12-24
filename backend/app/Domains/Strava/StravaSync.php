<?php

namespace App\Domains\Strava;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Integrations\IntegrationLog;
use App\Support\Sync\RecordMeta;
use Illuminate\Support\Facades\Cache;

/**
 * Fetches runs, shoes and details from Strava into the activities collection. One Strava action at a time
 * (sync, detail, disconnect) through a cache lock, so two devices never refresh or overwrite each other.
 */
final class StravaSync
{
    private const RUN_TYPES = ['Run', 'TrailRun', 'VirtualRun'];

    /** A first connection fetches this many recent days first; the rest of the history follows through the backfill. */
    private const FIRST_IMPORT_DAYS = 30;

    private const MAX_PAGES = 10;

    /** Pages of 200 activities the backfill reads per sync (1 request each). */
    private const BACKFILL_PAGES = 5;

    /** Per sync at most this many activities get details (2 requests each); Strava allows 100 reads per 15 minutes. */
    private const DETAIL_BATCH = 20;

    private const STREAM_KEYS = 'time,distance,heartrate,altitude,cadence';

    private const SAME_RUN_MS = 3 * 60 * 1000;

    public function __construct(
        private readonly StravaClient $client,
        private readonly ActivityWriter $writer,
        private readonly IntegrationLog $log,
        private readonly AutoLinkService $autoLink,
    ) {}

    /**
     * @return array{imported: int, detailed: int, linked: int, lastSync: int, shoes: list<array<mixed, mixed>>}
     */
    public function sync(): array
    {
        return $this->exclusive(function (): array {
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
                $runs = array_values(array_filter($list, static fn (mixed $a): bool => is_array($a) && in_array($a['sport_type'] ?? $a['type'] ?? null, self::RUN_TYPES, true)));
                $imported += $this->store($runs, $startedAt);
                if (count($list) < 200) {
                    break;
                }
            }

            $backfill = $this->backfill($tokens, $startedAt);
            $imported += $backfill['imported'];

            $shoes = $this->shoes($tokens, $tokens['shoes'] ?? []);
            $current = $this->client->tokens();
            if ($current !== null) {
                $this->client->saveTokens([...$current, 'lastSync' => $startedAt, 'shoes' => $shoes, 'backfillBefore' => $backfill['before'], 'backfillDone' => $backfill['done']]);
            }

            $detailed = 0;
            try {
                foreach ($this->writer->withoutDetail(self::DETAIL_BATCH) as $id) {
                    $this->fetchDetail($tokens, $id);
                    $detailed++;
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

            $this->log->write('strava', 'info', "Sync klaar: {$imported} loopjes, {$detailed} met details.");

            return ['imported' => $imported, 'detailed' => $detailed, 'linked' => $linked, 'lastSync' => $startedAt, 'shoes' => $shoes];
        });
    }

    /** True while old activities are still to be fetched or still lack laps and streams. */
    public function pending(): bool
    {
        $tokens = $this->client->tokens();
        if ($tokens === null) {
            return false;
        }

        return ($tokens['backfillDone'] ?? false) !== true || $this->writer->withoutDetail(1) !== [];
    }

    /**
     * Walks back in time through the whole Strava history in batches, resuming at the stored cursor
     * (`backfillBefore`, epoch seconds). Existing runs are updated in place, so nothing is stored twice.
     *
     * @param  array<mixed, mixed>  $tokens
     * @return array{imported: int, before: int|null, done: bool}
     */
    private function backfill(array $tokens, int $startedAt): array
    {
        $cursor = is_numeric($tokens['backfillBefore'] ?? null) ? (int) $tokens['backfillBefore'] : null;
        if (($tokens['backfillDone'] ?? false) === true) {
            return ['imported' => 0, 'before' => $cursor, 'done' => true];
        }
        $before = $cursor ?? intdiv($startedAt, 1000);
        $imported = 0;
        $done = false;
        try {
            for ($page = 1; $page <= self::BACKFILL_PAGES; $page++) {
                $list = $this->client->get($tokens, '/athlete/activities', ['before' => $before, 'per_page' => 200, 'page' => 1]);
                $list = is_array($list) ? array_values(array_filter($list, 'is_array')) : [];
                if ($list === []) {
                    $done = true;
                    break;
                }
                $runs = array_values(array_filter($list, static fn (array $a): bool => in_array($a['sport_type'] ?? $a['type'] ?? null, self::RUN_TYPES, true)));
                $imported += $this->store($runs, $startedAt);
                $oldest = min(array_map(static fn (array $a): int => is_string($a['start_date'] ?? null) ? (int) strtotime($a['start_date']) : $before, $list));
                if (count($list) < 200 || $oldest >= $before) {
                    $done = true;
                    break;
                }
                $before = $oldest;
            }
        } catch (StravaException $e) {
            // Limit reached or Strava briefly away: the next sync restarts at the same cursor.
            $this->log->write('strava', 'warn', 'Oude loopjes ophalen gestopt: '.$e->getMessage());
        }

        return ['imported' => $imported, 'before' => $before, 'done' => $done];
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
        if ($stream !== null || $existing['detail'] === 'none' || $existing['source'] === 'health') {
            return ['activity' => $this->activity($id), 'streams' => $stream];
        }

        return $this->exclusive(function () use ($id): array {
            $this->fetchDetail($this->client->freshTokens(), $id);

            return ['activity' => $this->activity($id), 'streams' => $this->writer->stream($id)];
        });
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
                'gearId' => $a['gear_id'] ?? null,
            ];
            $known = $existing[$id] ?? null;
            if ($known !== null) {
                $record['updatedAt'] = max($stamp, $known['updatedAt'] + 1);
                if (! $known['deleted'] && $known['detail'] !== null) {
                    $record += ['laps' => $known['laps'], 'bestEfforts' => $known['bestEfforts'], 'detail' => $known['detail']];
                }
            }
            $records[] = $record;
        }
        $this->writer->write($records);
        $this->dropHealthDuplicates($records, $stamp);

        return count($records);
    }

    /**
     * An Apple Health import of the same run becomes a tombstone as soon as Strava has it.
     *
     * @param  list<array<mixed, mixed>>  $runs
     */
    private function dropHealthDuplicates(array $runs, int $stamp): void
    {
        $gone = [];
        foreach ($this->writer->healthStarts() as $id => $startedAt) {
            foreach ($runs as $run) {
                $runStart = $run['startedAt'] ?? 0;
                if (is_int($runStart) && abs($runStart - $startedAt) <= self::SAME_RUN_MS) {
                    $known = $this->writer->existing([$id])[$id] ?? null;
                    $gone[] = ['id' => $id, 'updatedAt' => max($stamp, ($known['updatedAt'] ?? 0) + 1), 'deleted' => true];
                    break;
                }
            }
        }
        $this->writer->write($gone);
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
            'detail' => $streams !== null ? 'ok' : 'none',
        ]]);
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
        $lock = Cache::lock('strava-action', 120);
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
