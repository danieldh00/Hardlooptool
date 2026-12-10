<?php

namespace App\Domains\LegacyImport;

use Illuminate\Support\Facades\DB;

/**
 * Reads the old app's PostgreSQL database through the read-only 'legacy' connection (LEGACY_DATABASE_URL).
 */
final class DatabaseLegacySource implements LegacySource
{
    private const TABLES = ['trainings', 'history', 'profile', 'activities'];

    public function __construct(private readonly string $connection = 'legacy') {}

    public function records(string $collection): iterable
    {
        if (! in_array($collection, self::TABLES, true)) {
            return;
        }
        foreach (DB::connection($this->connection)->table($collection)->select('record')->orderBy('id')->cursor() as $row) {
            $record = is_string($row->record ?? null) ? json_decode($row->record, true) : null;
            if (is_array($record)) {
                /** @var array<string, mixed> $record */
                yield $record;
            }
        }
    }

    public function streams(): iterable
    {
        $rows = DB::connection($this->connection)->table('activity_streams')->select(['id', 'updated_at', 'data'])->orderBy('id')->cursor();
        foreach ($rows as $row) {
            $data = is_string($row->data ?? null) ? json_decode($row->data, true) : null;
            if (is_array($data) && is_string($row->id ?? null)) {
                yield ['id' => $row->id, 'updatedAt' => is_numeric($row->updated_at) ? (int) $row->updated_at : 0, 'data' => $data];
            }
        }
    }
}
