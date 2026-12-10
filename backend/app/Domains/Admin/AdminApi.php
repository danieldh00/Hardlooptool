<?php

namespace App\Domains\Admin;

use App\Domains\Sync\SyncService;
use App\Support\Sync\RecordMeta;
use App\Support\Sync\SyncCollection;

/**
 * The operations of the admin API on the collections. Reads and writes go through SyncService, so they follow the same
 * rules as the app's own sync: last updatedAt wins, a strictly increasing changedAt, one writer at a time.
 */
final class AdminApi
{
    private const OWN_KEYS = ['id', 'updatedAt', 'changedAt', 'deleted'];

    public function __construct(
        private readonly SyncService $sync,
        private readonly AdminPrograms $programs,
    ) {}

    /**
     * Contract description with the number of live records per collection.
     *
     * @return array<string, mixed>
     */
    public function meta(): array
    {
        $collections = [];
        foreach (AdminRegistry::collections() as $collection) {
            $collections[] = $collection->describe() + ['count' => $this->count($collection)];
        }
        $version = config('app.version');

        return [
            'contractVersion' => AdminRegistry::CONTRACT_VERSION,
            'app' => 'hardlopen',
            'appVersion' => is_string($version) ? $version : '0.0.0',
            'serverTime' => RecordMeta::nowMs(),
            'collections' => $collections,
        ];
    }

    /**
     * One page, ascending by changedAt then id, tombstones included.
     *
     * @param  array{changedAt: int, id: string}|null  $after
     * @return array{items: list<array<string, mixed>>, nextCursor: string|null, serverTime: int}
     */
    public function list(AdminCollection $collection, int $since, ?array $after, int $limit): array
    {
        if ($collection->computed) {
            $all = array_values(array_filter(
                $this->programs->all(),
                static fn (array $item): bool => self::int($item['changedAt']) >= $since
                    && ($after === null || [self::int($item['changedAt']), $item['id']] > [$after['changedAt'], $after['id']]),
            ));
            $items = array_slice($all, 0, $limit);
            $more = count($all) > $limit;
            $serverTime = RecordMeta::nowMs();
        } else {
            $store = $this->store($collection);
            $serverTime = RecordMeta::nowMs();
            $page = $this->sync->read(static fn (): array => $store->page($since, $after, $limit));
            $items = array_map(static fn (array $record): array => AdminItems::toApi($collection->name, $record), $page['items']);
            $more = $page['more'];
        }
        $last = $items === [] ? null : $items[count($items) - 1];

        return [
            'items' => $items,
            'nextCursor' => $more && $last !== null ? AdminCursor::encode(self::int($last['changedAt']), self::string($last['id'])) : null,
            'serverTime' => $serverTime,
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    public function get(AdminCollection $collection, string $id): ?array
    {
        if ($collection->computed) {
            foreach ($this->programs->all() as $item) {
                if ($item['id'] === $id) {
                    return $item;
                }
            }

            return null;
        }
        $record = $this->store($collection)->find($id);

        return $record === null ? null : AdminItems::toApi($collection->name, $record);
    }

    /**
     * @param  array<string, mixed>  $body
     * @return array<string, mixed>
     */
    public function create(AdminCollection $collection, array $body): array
    {
        $data = AdminInput::pickEditable($collection, $body);
        $store = $this->store($collection);
        $id = rtrim(strtr(base64_encode(random_bytes(12)), '+/', '-_'), '=');

        $record = $this->sync->write($store, $id, static function (?array $existing) use ($store, $data, $id): array {
            if ($existing !== null) {
                throw new AdminError(409, 'conflict', 'Er bestaat al een record met dit id');
            }

            return $store->clean($data + ['id' => $id, 'updatedAt' => RecordMeta::nowMs()]);
        });

        return AdminItems::toApi($collection->name, $record);
    }

    /**
     * Changes the editable fields; fields that are not sent stay as they are (also fields this API does not know).
     *
     * @param  array<string, mixed>  $body
     * @return array<string, mixed>
     */
    public function update(AdminCollection $collection, string $id, array $body, float $ifMatch): array
    {
        $data = AdminInput::pickEditable($collection, $body);
        $store = $this->store($collection);

        $record = $this->sync->write($store, $id, function (?array $existing) use ($collection, $store, $data, $id, $ifMatch): array {
            $existing = $this->checked($collection, $existing, $ifMatch);
            $kept = array_diff_key($existing, array_flip(self::OWN_KEYS));

            return $store->clean($data + $kept + ['id' => $id, 'updatedAt' => $this->nextVersion($existing)]);
        });

        return AdminItems::toApi($collection->name, $record);
    }

    /**
     * Deletes by writing a tombstone.
     */
    public function remove(AdminCollection $collection, string $id, float $ifMatch): void
    {
        $store = $this->store($collection);

        $this->sync->write($store, $id, function (?array $existing) use ($collection, $id, $ifMatch): array {
            $existing = $this->checked($collection, $existing, $ifMatch);

            return ['id' => $id, 'updatedAt' => $this->nextVersion($existing), 'deleted' => true];
        });
    }

    /**
     * The stored record when it exists and the version matches; 404 or 412 otherwise.
     *
     * @param  array<string, mixed>|null  $existing
     * @return array<string, mixed>
     */
    private function checked(AdminCollection $collection, ?array $existing, float $ifMatch): array
    {
        if ($existing === null || ($existing['deleted'] ?? false) === true) {
            throw AdminError::notFound('Record niet gevonden');
        }
        if ($ifMatch !== (float) self::int($existing['updatedAt'] ?? null)) {
            throw new AdminError(412, 'version_conflict', 'Het record is intussen gewijzigd', ['current' => AdminItems::toApi($collection->name, $existing)]);
        }

        return $existing;
    }

    /**
     * A change from the server must always be newer than what is stored, also when a device with a fast clock wrote it.
     *
     * @param  array<string, mixed>  $existing
     */
    private function nextVersion(array $existing): int
    {
        return max(RecordMeta::nowMs(), self::int($existing['updatedAt'] ?? null) + 1);
    }

    private function count(AdminCollection $collection): int
    {
        return $collection->computed ? count($this->programs->all()) : $this->store($collection)->liveCount();
    }

    private function store(AdminCollection $collection): SyncCollection
    {
        foreach ($this->sync->all() as $store) {
            if ($store->name() === $collection->name) {
                return $store;
            }
        }

        throw new \LogicException("No store for {$collection->name}");
    }

    private static function int(mixed $value): int
    {
        return is_numeric($value) ? (int) $value : 0;
    }

    private static function string(mixed $value): string
    {
        return is_string($value) ? $value : '';
    }
}
