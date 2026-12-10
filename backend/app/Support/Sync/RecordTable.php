<?php

namespace App\Support\Sync;

use Illuminate\Support\Facades\DB;
use stdClass;

/**
 * Generic storage of a synced collection in its own table, driven by a field spec.
 *
 * Every table has: id (uuid v5 of the client id), legacy_id (the client id), updated_at and changed_at
 * (timestamptz, millisecond precision), deleted, plus the fields of the spec.
 * Spec: client key => [column, kind, optional]. Kinds: text, int, bool, json, ms, date.
 * A field marked optional is left out of the JSON when it is null.
 */
final class RecordTable
{
    private const CHUNK = 300;

    /**
     * @param  array<string, array{0: string, 1: string, 2?: bool}>  $fields
     */
    public function __construct(
        private readonly string $table,
        private readonly string $collection,
        private readonly array $fields,
    ) {}

    /**
     * Inserts or updates records; an existing row with an equal or newer updated_at is left alone.
     *
     * @param  list<array<string, mixed>>  $records  cleaned records, each with changedAt
     */
    public function upsert(array $records): void
    {
        foreach (array_chunk($records, self::CHUNK) as $chunk) {
            $this->upsertChunk($chunk);
        }
    }

    /**
     * @param  list<array<string, mixed>>  $records
     */
    private function upsertChunk(array $records): void
    {
        $columns = ['id', 'legacy_id', 'updated_at', 'changed_at', 'deleted'];
        $holders = ['?', '?', $this->msHolder(), $this->msHolder(), '?'];
        foreach ($this->fields as [$column, $kind]) {
            $columns[] = $column;
            $holders[] = $this->holder($kind);
        }

        $bindings = [];
        foreach ($records as $record) {
            $id = $record['id'];
            if (! is_string($id)) {
                throw new \InvalidArgumentException('Record without a client id');
            }
            $deleted = ($record['deleted'] ?? false) === true;
            array_push($bindings, RecordMeta::uuid($this->collection, $id), $id, $record['updatedAt'], $record['changedAt'], $deleted);
            foreach ($this->fields as $key => [, $kind]) {
                $bindings[] = $deleted ? null : $this->encode($kind, $record[$key] ?? null);
            }
        }

        $row = '('.implode(', ', $holders).')';
        $updates = implode(', ', array_map(
            static fn (string $column): string => "{$column} = EXCLUDED.{$column}",
            array_slice($columns, 2),
        ));
        $sql = sprintf(
            'insert into %1$s (%2$s) values %3$s on conflict (id) do update set %4$s where %1$s.updated_at < EXCLUDED.updated_at',
            $this->table,
            implode(', ', $columns),
            implode(', ', array_fill(0, count($records), $row)),
            $updates,
        );

        DB::insert($sql, $bindings);
    }

    /**
     * All records in the client's JSON shape, ordered by client id.
     *
     * @return list<array<string, mixed>>
     */
    public function snapshot(): array
    {
        return $this->fetch('', [], 'order by legacy_id collate "C"');
    }

    /**
     * One record (a tombstone included) by client id, or null.
     *
     * @return array<string, mixed>|null
     */
    public function find(string $legacyId): ?array
    {
        return $this->fetch('where legacy_id = ?', [$legacyId], 'limit 1')[0] ?? null;
    }

    /**
     * Records changed at or after $since (epoch ms), ordered by changedAt then client id, after the cursor
     * ({changedAt, id}) when given. Returns at most $limit records and whether there are more.
     *
     * @param  array{changedAt: int, id: string}|null  $after
     * @return array{items: list<array<string, mixed>>, more: bool}
     */
    public function page(int $since, ?array $after, int $limit): array
    {
        $where = 'where changed_at >= '.$this->msHolder();
        $bindings = [$since];
        if ($after !== null) {
            $where .= ' and (changed_at > '.$this->msHolder().' or (changed_at = '.$this->msHolder().' and legacy_id collate "C" > ?))';
            array_push($bindings, $after['changedAt'], $after['changedAt'], $after['id']);
        }
        $rows = $this->fetch($where, $bindings, 'order by changed_at, legacy_id collate "C" limit '.($limit + 1));

        return ['items' => array_slice($rows, 0, $limit), 'more' => count($rows) > $limit];
    }

    /**
     * Number of records that are not tombstones.
     */
    public function liveCount(): int
    {
        return DB::table($this->table)->where('deleted', false)->count();
    }

    /**
     * @param  list<mixed>  $bindings
     * @return list<array<string, mixed>>
     */
    private function fetch(string $where, array $bindings, string $tail): array
    {
        $select = ['legacy_id', 'deleted', $this->msExpression('updated_at').' as updated_ms', $this->msExpression('changed_at').' as changed_ms'];
        foreach ($this->fields as [$column, $kind]) {
            $select[] = $kind === 'date' ? "to_char({$column}, 'YYYY-MM-DD') as {$column}"
                : ($kind === 'ms' ? $this->msExpression($column)." as {$column}" : $column);
        }

        $records = [];
        $sql = 'select '.implode(', ', $select).' from '.$this->table.' '.$where.' '.$tail;
        foreach (DB::select($sql, $bindings) as $row) {
            if ($row instanceof stdClass) {
                $records[] = $this->decode($row);
            }
        }

        return $records;
    }

    public function total(): int
    {
        return DB::table($this->table)->count();
    }

    public function maxChangedAt(): int
    {
        $value = DB::scalar('select '.$this->msExpression('max(changed_at)').' as last from '.$this->table);

        return is_numeric($value) ? (int) $value : 0;
    }

    /**
     * @return array<string, mixed>
     */
    private function decode(stdClass $row): array
    {
        $record = ['id' => $row->legacy_id, 'updatedAt' => $this->int($row->updated_ms), 'changedAt' => $this->int($row->changed_ms)];
        if ($this->isTrue($row->deleted)) {
            return $record + ['deleted' => true];
        }

        foreach ($this->fields as $key => $field) {
            $value = $this->decodeValue($field[1], $row->{$field[0]});
            if ($value === null && ($field[2] ?? false)) {
                continue;
            }
            $record[$key] = $value;
        }

        return $record;
    }

    private function decodeValue(string $kind, mixed $value): mixed
    {
        if ($value === null) {
            return null;
        }

        return match ($kind) {
            'int', 'ms' => $this->int($value),
            'bool' => $this->isTrue($value),
            'json' => is_string($value) ? json_decode($value, true) : null,
            default => $value,
        };
    }

    private function encode(string $kind, mixed $value): mixed
    {
        if ($value === null) {
            return null;
        }

        return $kind === 'json' ? json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) : $value;
    }

    private function holder(string $kind): string
    {
        return match ($kind) {
            'json' => '?::jsonb',
            'ms' => $this->msHolder(),
            'date' => '?::date',
            default => '?',
        };
    }

    private function msHolder(): string
    {
        return 'to_timestamp((?)::double precision / 1000)';
    }

    private function msExpression(string $column): string
    {
        return "(extract(epoch from {$column}) * 1000)::bigint";
    }

    private function int(mixed $value): int
    {
        return is_numeric($value) ? (int) $value : 0;
    }

    private function isTrue(mixed $value): bool
    {
        return $value === true || $value === 1 || $value === '1' || $value === 't' || $value === 'true';
    }
}
