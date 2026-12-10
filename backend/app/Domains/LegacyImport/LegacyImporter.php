<?php

namespace App\Domains\LegacyImport;

use App\Domains\Profile\ProfileCleaner;
use App\Domains\Sync\SyncService;
use App\Support\Sync\InvalidRecord;
use App\Support\Sync\RecordMeta;
use App\Support\Sync\SyncCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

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
     * @return array{collections: array<string, array{old: int, unique: int, new: int, cleaned: int, newer: int, rejected: list<array{id: string, reason: string}>, mismatches: list<string>}>, streams: array{old: int, imported: int, orphans: int}, adminTokens: array{old: int, imported: int}, ok: bool}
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
            $adminTokens = $this->importAdminTokens($source);
        } catch (\Throwable $error) {
            DB::rollBack();
            throw $error;
        }
        $dryRun ? DB::rollBack() : DB::commit();

        $ok = $streams['orphans'] === 0;
        foreach ($collections as $report) {
            $ok = $ok && $report['rejected'] === [] && $report['mismatches'] === [];
        }

        return ['collections' => $collections, 'streams' => $streams, 'adminTokens' => $adminTokens, 'ok' => $ok];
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
     * Carry over the admin API tokens by hash, so the dashboard keeps working without new tokens. Repeating is harmless
     * (unique hash); a token that was revoked in the new app stays as it is.
     *
     * @return array{old: int, imported: int}
     */
    private function importAdminTokens(LegacySource $source): array
    {
        $tokens = $source->adminTokens();
        $imported = 0;
        foreach ($tokens as $token) {
            $hash = $token['hash'] ?? null;
            $scope = $token['scope'] ?? null;
            $createdAt = $token['createdAt'] ?? null;
            if (! is_string($hash) || preg_match('/^[0-9a-f]{64}$/', $hash) !== 1 || ! in_array($scope, ['read', 'write'], true) || ! is_numeric($createdAt)) {
                continue;
            }
            $revokedAt = $token['revokedAt'] ?? null;
            $id = $token['id'] ?? null;
            $name = is_scalar($token['name'] ?? null) ? mb_substr((string) $token['name'], 0, 60) : 'Dashboard';
            $hint = is_scalar($token['hint'] ?? null) ? mb_substr((string) $token['hint'], -4) : '????';
            $inserted = DB::affectingStatement(
                'insert into admin_tokens (id, name, scope, token_hash, hint, created_at, revoked_at) values (?, ?, ?, ?, ?, to_timestamp((?)::double precision / 1000), case when ?::double precision is null then null else to_timestamp((?)::double precision / 1000) end) on conflict (token_hash) do nothing',
                [
                    is_string($id) && Str::isUuid($id) ? $id : (string) Str::uuid(),
                    $name,
                    $scope,
                    $hash,
                    $hint,
                    $createdAt,
                    is_numeric($revokedAt) ? $revokedAt : null,
                    is_numeric($revokedAt) ? $revokedAt : null,
                ],
            );
            $imported += $inserted;
        }

        return ['old' => count($tokens), 'imported' => $imported];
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
