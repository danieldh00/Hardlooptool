<?php

namespace App\Domains\Activities;

use App\Domains\Sync\ServerWriter;
use App\Support\Sync\RecordMeta;
use Illuminate\Support\Facades\DB;

/**
 * Server-side writes of activities (clients never send them). Follows the sync contract: validation through
 * ActivityCleaner, a strictly increasing changedAt under the same advisory lock as device syncs.
 */
final class ActivityWriter
{
    public function __construct(
        private readonly ActivityCollection $activities,
        private readonly ServerWriter $writer,
    ) {}

    /**
     * @param  list<array<string, mixed>>  $records  raw activity records (id, updatedAt, ...)
     */
    public function write(array $records): void
    {
        if ($records === []) {
            return;
        }
        $clean = [];
        foreach ($records as $record) {
            $clean[] = $this->activities->clean($record);
        }

        $this->writer->write($this->activities, $clean);
    }

    /**
     * Stored detail (laps, best efforts) and version of known activities, so a re-sync keeps them.
     *
     * @param  list<string>  $ids  client ids
     * @return array<string, array{updatedAt: int, deleted: bool, source: string|null, detail: string|null, description: string|null, calories: int|null, metrics: mixed, laps: mixed, bestEfforts: mixed, startedAt: int, distance: int, elapsed: int}>
     */
    public function existing(array $ids): array
    {
        $out = [];
        foreach (array_chunk($ids, 500) as $chunk) {
            $rows = DB::table('activities')->whereIn('legacy_id', $chunk)
                ->selectRaw('legacy_id, deleted, source, detail, description, calories, metrics, laps, best_efforts, distance_m, elapsed_s, (extract(epoch from started_at) * 1000)::bigint as started_ms, (extract(epoch from updated_at) * 1000)::bigint as updated_ms')
                ->get();
            foreach ($rows as $row) {
                $out[self::text($row->legacy_id)] = [
                    'updatedAt' => is_numeric($row->updated_ms) ? (int) $row->updated_ms : 0,
                    'deleted' => (bool) $row->deleted,
                    'source' => is_string($row->source) ? $row->source : null,
                    'detail' => is_string($row->detail) ? $row->detail : null,
                    'description' => is_string($row->description) ? $row->description : null,
                    'calories' => is_numeric($row->calories) ? (int) $row->calories : null,
                    'metrics' => is_string($row->metrics) ? json_decode($row->metrics, true) : null,
                    'laps' => is_string($row->laps) ? json_decode($row->laps, true) : null,
                    'bestEfforts' => is_string($row->best_efforts) ? json_decode($row->best_efforts, true) : null,
                    'startedAt' => is_numeric($row->started_ms) ? (int) $row->started_ms : 0,
                    'distance' => is_numeric($row->distance_m) ? (int) $row->distance_m : 0,
                    'elapsed' => is_numeric($row->elapsed_s) ? (int) $row->elapsed_s : 0,
                ];
            }
        }

        return $out;
    }

    /**
     * Validates one raw record like a sync would; throws InvalidRecord when it is not acceptable.
     *
     * @param  array<string, mixed>  $record
     * @return array<string, mixed>
     */
    public function clean(array $record): array
    {
        return $this->activities->clean($record);
    }

    /**
     * Started-at (ms) of every live activity, to recognise the same run from another source.
     *
     * @return list<int>
     */
    public function liveStarts(): array
    {
        $rows = DB::table('activities')->where('deleted', false)->whereNotNull('started_at')
            ->selectRaw('(extract(epoch from started_at) * 1000)::bigint as started_ms')->get();
        $out = [];
        foreach ($rows as $row) {
            if (is_numeric($row->started_ms)) {
                $out[] = (int) $row->started_ms;
            }
        }

        return $out;
    }

    /**
     * Every live activity with what is needed to recognise the same training from another source.
     *
     * @return list<array{id: string, source: 'strava'|'garmin'|'health', sport: string, startedAt: int, elapsed: int, detailed: bool}>
     */
    public function starts(): array
    {
        $rows = DB::table('activities')->where('deleted', false)->whereNotNull('started_at')
            ->selectRaw('legacy_id, source, sport, detail, coalesce(nullif(elapsed_s, 0), moving_s, 0) as elapsed, (extract(epoch from started_at) * 1000)::bigint as started_ms')->get();
        $out = [];
        foreach ($rows as $row) {
            $out[] = [
                'id' => self::text($row->legacy_id),
                'source' => $row->source === 'garmin' || $row->source === 'health' ? $row->source : 'strava',
                'sport' => self::text($row->sport) ?: 'Run',
                'startedAt' => is_numeric($row->started_ms) ? (int) $row->started_ms : 0,
                'elapsed' => is_numeric($row->elapsed) ? (int) $row->elapsed : 0,
                'detailed' => $row->detail !== null,
            ];
        }

        return $out;
    }

    /**
     * Activities of one source that still need laps and streams, newest first.
     *
     * @param  'strava'|'garmin'  $source
     * @return list<string> client ids
     */
    public function withoutDetail(int $limit, string $source = 'strava'): array
    {
        $ids = DB::table('activities')->where('deleted', false)->where('source', $source)->whereNull('detail')
            ->orderByDesc('started_at')->limit($limit)->pluck('legacy_id')->all();

        return array_values(array_map(static fn (mixed $id): string => self::text($id), $ids));
    }

    /**
     * Strava activities with details from before calories were kept, newest first.
     *
     * @return list<string> client ids
     */
    public function withoutCalories(int $limit): array
    {
        $ids = DB::table('activities')->where('deleted', false)->where('source', 'strava')->whereNotNull('detail')->whereNull('calories')
            ->orderByDesc('started_at')->limit($limit)->pluck('legacy_id')->all();

        return array_values(array_map(static fn (mixed $id): string => self::text($id), $ids));
    }

    /** Number of Strava activities whose details are still to be fetched. */
    public function countWithoutDetail(): int
    {
        return DB::table('activities')->where('deleted', false)->where('source', 'strava')->whereNull('detail')->count();
    }

    /**
     * One stored activity in the sync JSON shape, or null when unknown.
     *
     * @return array<string, mixed>|null
     */
    public function record(string $id): ?array
    {
        return $this->activities->find($id);
    }

    /**
     * @param  array<mixed, mixed>  $streams
     */
    public function putStream(string $activityId, array $streams): void
    {
        DB::table('activity_streams')->upsert(
            [['activity_id' => RecordMeta::uuid('activities', $activityId), 'updated_at' => now(), 'data' => json_encode($streams, JSON_THROW_ON_ERROR)]],
            ['activity_id'],
            ['updated_at', 'data'],
        );
    }

    /**
     * @return array<mixed, mixed>|null
     */
    public function stream(string $activityId): ?array
    {
        $data = DB::table('activity_streams')->where('activity_id', RecordMeta::uuid('activities', $activityId))->value('data');
        $decoded = is_string($data) ? json_decode($data, true) : null;

        return is_array($decoded) ? $decoded : null;
    }

    private static function text(mixed $value): string
    {
        return is_scalar($value) ? (string) $value : '';
    }
}
