<?php

namespace App\Domains\Activities;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/** Storage of the thinned GPS lines (table activity_tracks), built from the per-second data of any source. */
final class Tracks
{
    /** Lines built per request: enough to catch up quickly, few enough to answer within a second or so. */
    private const BUILD = 40;

    private const PAGE = 200;

    private const LOCK = 7_290_029;

    /**
     * Lines written after $after, oldest first, after building the ones that are missing or out of date.
     *
     * @return array{tracks: list<array{id: string, points: string}>, next: int, more: bool}
     */
    public function after(int $after): array
    {
        $building = $this->build();
        // A cursor from before the table was rebuilt: start over.
        $highest = DB::table('activity_tracks')->max('version');
        $after = is_numeric($highest) && $after > (int) $highest ? 0 : $after;
        $rows = DB::table('activity_tracks')->join('activities', 'activities.id', '=', 'activity_tracks.activity_id')
            ->select(['activities.legacy_id', 'activity_tracks.version', 'activity_tracks.points'])
            ->where('activity_tracks.version', '>', $after)->where('activities.deleted', false)
            ->orderBy('activity_tracks.version')->limit(self::PAGE)->get();
        $tracks = [];
        $next = $after;
        foreach ($rows as $row) {
            $next = is_numeric($row->version) ? (int) $row->version : $next;
            // An empty line only says that this training has no GPS (any more).
            if (is_string($row->legacy_id) && is_string($row->points)) {
                $tracks[] = ['id' => $row->legacy_id, 'points' => $row->points];
            }
        }

        return ['tracks' => $tracks, 'next' => $next, 'more' => $building || count($rows) === self::PAGE];
    }

    /** Builds a batch of lines; true when there is more to do. */
    private function build(): bool
    {
        return DB::transaction(function (): bool {
            // One writer at a time: versions then become visible in order and a device can never skip one.
            DB::select('select pg_advisory_xact_lock(?)', [self::LOCK]);
            $ids = DB::table('activity_streams')->join('activities', 'activities.id', '=', 'activity_streams.activity_id')
                ->leftJoin('activity_tracks', 'activity_tracks.activity_id', '=', 'activity_streams.activity_id')
                ->where('activities.deleted', false)
                ->where(static fn (Builder $query): Builder => $query->whereNull('activity_tracks.activity_id')->orWhereColumn('activity_tracks.built_at', '<', 'activity_streams.updated_at'))
                ->orderByDesc('activities.started_at')->limit(self::BUILD)->pluck('activity_streams.activity_id')->all();
            $highest = DB::table('activity_tracks')->max('version');
            $version = is_numeric($highest) ? (int) $highest : 0;
            foreach ($ids as $id) {
                // One at a time: the per-second data of a long ride takes a few MB.
                $stream = DB::table('activity_streams')->where('activity_id', $id)->select(['data', 'updated_at'])->first();
                $data = is_string($stream?->data) ? json_decode($stream->data, true) : null;
                DB::table('activity_tracks')->upsert([[
                    'activity_id' => $id,
                    'version' => ++$version,
                    'built_at' => $stream?->updated_at,
                    'points' => is_array($data) ? TrackLine::fromStream($data) : '',
                ]], ['activity_id'], ['version', 'built_at', 'points']);
            }

            return count($ids) === self::BUILD;
        });
    }
}
