<?php

namespace App\Domains\LegacyImport;

use RuntimeException;

/**
 * Reads a snapshot file: the JSON the old app returns on GET /api/sync. Contains no streams.
 */
final class FileLegacySource implements LegacySource
{
    /** @var array<mixed, mixed> */
    private readonly array $snapshot;

    public function __construct(string $path)
    {
        $json = is_file($path) ? file_get_contents($path) : false;
        $data = $json === false ? null : json_decode($json, true);
        if (! is_array($data)) {
            throw new RuntimeException("Kan {$path} niet lezen als JSON-snapshot");
        }
        $this->snapshot = $data;
    }

    public function records(string $collection): iterable
    {
        $records = $this->snapshot[$collection] ?? [];
        foreach (is_array($records) ? $records : [] as $record) {
            if (is_array($record)) {
                /** @var array<string, mixed> $record */
                yield $record;
            }
        }
    }

    public function streams(): iterable
    {
        return [];
    }

    public function adminTokens(): array
    {
        $tokens = $this->snapshot['adminTokens'] ?? [];
        $out = [];
        foreach (is_array($tokens) ? $tokens : [] as $token) {
            if (is_array($token)) {
                /** @var array<string, mixed> $token */
                $out[] = $token;
            }
        }

        return $out;
    }
}
