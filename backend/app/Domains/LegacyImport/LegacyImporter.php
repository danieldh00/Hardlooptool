<?php

namespace App\Domains\LegacyImport;

use App\Domains\Profile\ProfileCleaner;
use App\Domains\Sync\SyncService;
use App\Support\Sync\InvalidRecord;
use App\Support\Sync\RecordMeta;
use App\Support\Sync\SyncCollection;
use Illuminate\Support\Facades\DB;

/**
 * Idempotent import of the old app's data (ADR omzetting: legacy_id + uuid v5, changedAt and updatedAt kept as they were).
 *
 * Every record goes through the same cleaner as a normal sync, then is written "last updatedAt wins": running the import
 * twice changes nothing, and a record that was edited in the new app after an earlier import is never overwritten.
 * Afterwards the new database is compared with the source: counts per collection and a field-by-field check per record.
 */
final class LegacyImporter
{
    public function __construct(private readonly SyncService $sync) {}

    /**
     * @return array{collections: array<string, array{old: int, unique: int, new: int, cleaned: int, newer: int, rejected: list<array{id: string, reason: string}>, mismatches: list<string>}>, streams: array{old: int, imported: int, orphans: int}, ok: bool}
     */
    public function run(LegacySource $source, bool $dryRun): array
    {
        DB::beginTransaction();
        try {
            DB::select('select pg_advisory_xact_lock(?)', [SyncService::LOCK_KEY]);
            $collections = [];
            foreach ($this->sync->all() as $collection) {
                $collections[$collection->name()] = $this->importCollection($collection, $source);
            }
            $streams = $this->importStreams($source);
        } catch (\Throwable $error) {
            DB::rollBack();
            throw $error;
        }
        $dryRun ? DB::rollBack() : DB::commit();

        $ok = $streams['orphans'] === 0;
        foreach ($collections as $report) {
            $ok = $ok && $report['rejected'] === [] && $report['mismatches'] === [];
        }

        return ['collections' => $collections, 'streams' => $streams, 'ok' => $ok];
    }

    /**
     * Store the record exactly as read (all fields, also unknown ones), once per distinct content.
     *
     * @param  array<array-key, mixed>  $raw
     */
    private function keepVerbatim(string $collection, array $raw, string $status): void
    {
        $json = (string) json_encode($raw, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $legacyId = is_scalar($raw['id'] ?? null) ? mb_substr((string) $raw['id'], 0, 64) : null;
        DB::statement(
            'insert into legacy_records (id, collection, legacy_id, status, record, imported_at) values (?, ?, ?, ?, ?::jsonb, now()) on conflict (id) do nothing',
            [RecordMeta::uuid('legacy-record', $collection.':'.$json), $collection, $legacyId, $status, $json],
        );
    }

    /**
     * @return array{old: int, unique: int, new: int, cleaned: int, newer: int, rejected: list<array{id: string, reason: string}>, mismatches: list<string>}
     */
    private function importCollection(SyncCollection $collection, LegacySource $source): array
    {
        $read = 0;
        $rejected = [];
        $expected = [];
        $changedOnly = 0;
        foreach ($source->records($collection->name()) as $raw) {
            $read++;
            if ($collection->name() === 'profile') {
                $raw['id'] = ProfileCleaner::ID;
            }
            try {
                $clean = $collection->clean($raw);
            } catch (InvalidRecord $error) {
                $rejected[] = ['id' => is_scalar($raw['id'] ?? null) ? (string) $raw['id'] : '?', 'reason' => $error->getMessage()];
                $this->keepVerbatim($collection->name(), $raw, 'rejected');

                continue;
            }
            $id = $clean['id'];
            $changedAt = $raw['changedAt'] ?? $clean['updatedAt'];
            if (! is_string($id) || ! is_int($clean['updatedAt']) || ! is_numeric($changedAt)) {
                continue;
            }
            $clean['changedAt'] = (int) $changedAt;
            if (self::canonical($clean) !== self::canonical($raw)) {
                $changedOnly++;
            }
            if (! isset($expected[$id]) || $clean['updatedAt'] > $expected[$id]['updatedAt']) {
                $expected[$id] = $clean;
            }
            $this->keepVerbatim($collection->name(), $raw, 'read');
        }

        $collection->upsert(array_values($expected));

        $mismatches = [];
        $newer = 0;
        $actual = [];
        foreach ($collection->snapshot() as $record) {
            if (is_string($record['id'])) {
                $actual[$record['id']] = $record;
            }
        }
        foreach ($expected as $id => $record) {
            $found = $actual[$id] ?? null;
            if ($found !== null && $found['updatedAt'] > $record['updatedAt']) {
                $newer++;   // edited in the new app after an earlier import: fine, not a difference

                continue;
            }
            if ($found === null || self::canonical($found) !== self::canonical($record)) {
                $mismatches[] = $id;
            }
        }

        return [
            'old' => $read,
            'unique' => count($expected),
            'new' => $collection->total(),
            'cleaned' => $changedOnly,
            'newer' => $newer,
            'rejected' => $rejected,
            'mismatches' => $mismatches,
        ];
    }

    /**
     * @return array{old: int, imported: int, orphans: int}
     */
    private function importStreams(LegacySource $source): array
    {
        $read = 0;
        $imported = 0;
        $orphans = 0;
        foreach ($source->streams() as $stream) {
            $read++;
            $activityId = RecordMeta::uuid('activities', $stream['id']);
            if (! DB::table('activities')->where('id', $activityId)->exists()) {
                $orphans++;

                continue;
            }
            DB::insert(
                'insert into activity_streams (activity_id, updated_at, data) values (?, to_timestamp((?)::double precision / 1000), ?::jsonb)
                 on conflict (activity_id) do update set updated_at = EXCLUDED.updated_at, data = EXCLUDED.data
                 where activity_streams.updated_at < EXCLUDED.updated_at',
                [$activityId, $stream['updatedAt'], json_encode($stream['data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)],
            );
            $imported++;
        }

        return ['old' => $read, 'imported' => $imported, 'orphans' => $orphans];
    }

    /**
     * Canonical form for comparing records: keys sorted, whole floats as ints, object keys as strings.
     */
    public static function canonical(mixed $value): string
    {
        return (string) json_encode(self::normalise($value), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private static function normalise(mixed $value): mixed
    {
        if (is_float($value) && floor($value) === $value && abs($value) < 1.0e15) {
            return (int) $value;
        }
        if (! is_array($value)) {
            return $value;
        }
        if (array_is_list($value)) {
            return array_map(self::normalise(...), $value);
        }
        $out = [];
        foreach ($value as $key => $item) {
            $out[(string) $key] = self::normalise($item);
        }
        ksort($out, SORT_STRING);

        return $out;
    }
}
