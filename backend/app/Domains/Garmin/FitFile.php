<?php

namespace App\Domains\Garmin;

/**
 * Reads the messages of a FIT file (the recording a Garmin watch makes), as far as the app needs them: field number
 * => raw value, before scale and offset. Pure, no I/O. Format: Garmin's "Flexible and Interoperable Data Transfer
 * Protocol". Developer fields and array fields are skipped; a file that breaks off keeps what was read so far.
 */
final class FitFile
{
    public const SESSION = 18;

    public const LAP = 19;

    public const RECORD = 20;

    public const TIMESTAMP = 253;

    /** Seconds between the Unix epoch and the FIT epoch (1989-12-31 00:00 UTC). */
    public const EPOCH = 631_065_600;

    private const WANTED = [self::SESSION, self::LAP, self::RECORD];

    /** Base type (low five bits) => size in bytes, signed, and the value that means "no value". */
    private const TYPES = [
        0x00 => [1, false, 0xFF], 0x01 => [1, true, 0x7F], 0x02 => [1, false, 0xFF], 0x0A => [1, false, 0x00], 0x0D => [1, false, 0xFF],
        0x03 => [2, true, 0x7FFF], 0x04 => [2, false, 0xFFFF], 0x0B => [2, false, 0x0000],
        0x05 => [4, true, 0x7FFFFFFF], 0x06 => [4, false, 0xFFFFFFFF], 0x0C => [4, false, 0x00000000],
    ];

    /**
     * @return array<int, list<array<int, int>>>|null messages per message number; null when this is not a FIT file
     */
    public static function messages(string $bytes): ?array
    {
        if (strlen($bytes) < 12 || substr($bytes, 8, 4) !== '.FIT') {
            return null;
        }
        $out = array_fill_keys(self::WANTED, []);
        $position = ord($bytes[0]);
        $end = min(strlen($bytes), $position + self::int($bytes, 4, 4, false));
        $definitions = [];
        $lastTimestamp = null;
        while ($position < $end) {
            $header = ord($bytes[$position++]);
            if (($header & 0xC0) === 0x40) {
                $definition = self::definition($bytes, $position, $end, ($header & 0x20) !== 0);
                if ($definition === null) {
                    break;
                }
                $definitions[$header & 0x0F] = $definition;
                $position += $definition['length'];

                continue;
            }
            // A compressed header carries the low five bits of the time; the message type then has two bits.
            $compressed = ($header & 0x80) !== 0;
            $definition = $definitions[$compressed ? ($header >> 5) & 0x03 : $header & 0x0F] ?? null;
            if ($definition === null || $position + $definition['size'] > $end) {
                break;
            }
            $fields = self::fields($bytes, $position, $definition);
            $position += $definition['size'];
            if ($compressed && $lastTimestamp !== null) {
                $lastTimestamp += (($header & 0x1F) - ($lastTimestamp & 0x1F)) & 0x1F;
                $fields[self::TIMESTAMP] = $lastTimestamp;
            }
            $lastTimestamp = $fields[self::TIMESTAMP] ?? $lastTimestamp;
            if (isset($out[$definition['message']])) {
                $out[$definition['message']][] = $fields;
            }
        }

        return $out;
    }

    /**
     * @return array{message: int, bigEndian: bool, fields: list<array{int, int, int}>, size: int, length: int}|null
     */
    private static function definition(string $bytes, int $position, int $end, bool $hasDeveloperFields): ?array
    {
        if ($position + 5 > $end) {
            return null;
        }
        $bigEndian = ord($bytes[$position + 1]) === 1;
        $count = ord($bytes[$position + 4]);
        $length = 5 + 3 * $count;
        if ($position + $length > $end) {
            return null;
        }
        $fields = [];
        $size = 0;
        for ($i = 0; $i < $count; $i++) {
            $at = $position + 5 + 3 * $i;
            $fields[] = [ord($bytes[$at]), ord($bytes[$at + 1]), ord($bytes[$at + 2])];
            $size += ord($bytes[$at + 1]);
        }
        if ($hasDeveloperFields) {
            if ($position + $length >= $end) {
                return null;
            }
            $developer = ord($bytes[$position + $length]);
            $length++;
            if ($position + $length + 3 * $developer > $end) {
                return null;
            }
            for ($i = 0; $i < $developer; $i++) {
                $size += ord($bytes[$position + $length + 3 * $i + 1]);
            }
            $length += 3 * $developer;
        }

        return ['message' => self::int($bytes, $position + 2, 2, $bigEndian), 'bigEndian' => $bigEndian, 'fields' => $fields, 'size' => $size, 'length' => $length];
    }

    /**
     * @param  array{message: int, bigEndian: bool, fields: list<array{int, int, int}>, size: int, length: int}  $definition
     * @return array<int, int>
     */
    private static function fields(string $bytes, int $position, array $definition): array
    {
        $out = [];
        foreach ($definition['fields'] as [$number, $size, $type]) {
            [$width, $signed, $invalid] = self::TYPES[$type & 0x1F] ?? [0, false, 0];
            if ($width === $size) {
                $value = self::int($bytes, $position, $size, $definition['bigEndian']);
                if ($value !== $invalid) {
                    $out[$number] = $signed && $value >= 1 << (8 * $size - 1) ? $value - (1 << (8 * $size)) : $value;
                }
            }
            $position += $size;
        }

        return $out;
    }

    private static function int(string $bytes, int $position, int $size, bool $bigEndian): int
    {
        $value = 0;
        for ($i = 0; $i < $size; $i++) {
            $value |= ord($bytes[$position + $i]) << (8 * ($bigEndian ? $size - 1 - $i : $i));
        }

        return $value;
    }
}
