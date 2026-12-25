<?php

namespace App\Support\Sync;

use Carbon\CarbonImmutable;
use Ramsey\Uuid\Uuid;

/**
 * The id and version every synced record carries, and the clock used to stamp changes.
 */
final class RecordMeta
{
    public const ID_PATTERN = '/^[A-Za-z0-9_-]{6,64}$/';

    /** Fixed namespace for the version-5 uuids derived from client ids. Never change it. */
    private const UUID_NAMESPACE = '8f0f6d2c-3b1e-5a4d-9c7e-2d6a1b4f9e03';

    /**
     * Checks id and updatedAt of a client record.
     *
     * @param  array<string, mixed>  $input
     * @return array{id: string, updatedAt: int}
     */
    public static function check(array $input): array
    {
        $id = self::idOrNull($input['id'] ?? null);
        if ($id === null) {
            throw new InvalidRecord('Ongeldig id');
        }
        $updatedAt = JsCompat::number($input['updatedAt'] ?? null);
        // Never more than a day ahead: one device with a wrong clock must not pin a record forever.
        if (! is_finite($updatedAt) || $updatedAt <= 0 || $updatedAt > self::nowMs() + 24 * 3600 * 1000) {
            throw new InvalidRecord('Ongeldige updatedAt');
        }

        return ['id' => $id, 'updatedAt' => (int) floor($updatedAt + 0.5)];
    }

    /**
     * A moment in epoch milliseconds, or null when it is not one the database can store (up to the year 9999).
     */
    public static function moment(mixed $value): ?int
    {
        $ms = JsCompat::number($value);

        return is_finite($ms) && $ms > 0 && $ms <= 253_402_300_799_999 ? (int) floor($ms + 0.5) : null;
    }

    /**
     * The value as client id when it is one (like the previous implementation, a number such as 123456 counts), else null.
     */
    public static function idOrNull(mixed $value): ?string
    {
        if (is_int($value) || (is_float($value) && floor($value) === $value && abs($value) < 1.0e15)) {
            $value = (string) (int) $value;
        }

        return is_string($value) && preg_match(self::ID_PATTERN, $value) === 1 ? $value : null;
    }

    /**
     * Deterministic uuid (v5) for a client id: the same old id always maps to the same new id, so imports are idempotent.
     */
    public static function uuid(string $collection, string $legacyId): string
    {
        return Uuid::uuid5(self::UUID_NAMESPACE, $collection.':'.$legacyId)->toString();
    }

    /**
     * Current time in epoch milliseconds (follows Carbon::setTestNow in tests).
     */
    public static function nowMs(): int
    {
        return CarbonImmutable::now()->getTimestampMs();
    }
}
