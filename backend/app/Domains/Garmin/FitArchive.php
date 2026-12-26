<?php

namespace App\Domains\Garmin;

/**
 * The FIT file from the ZIP that Garmin's download service returns. The production image has no zip extension, and
 * one stored or deflated entry is all that is needed here. A bare FIT file passes through unchanged.
 */
final class FitArchive
{
    /** A day of recording is a few MB; anything above this is not an activity. */
    private const MAX_BYTES = 40_000_000;

    private const DIRECTORY_ENTRY = "PK\x01\x02";

    private const DIRECTORY_END = "PK\x05\x06";

    public static function extract(string $bytes): ?string
    {
        if (substr($bytes, 8, 4) === '.FIT') {
            return $bytes;
        }
        $end = strrpos($bytes, self::DIRECTORY_END);
        if ($end === false || $end + 20 > strlen($bytes)) {
            return null;
        }
        $position = self::number($bytes, $end + 16, 4);
        // The sizes come from the central directory: the header in front of the data may leave them out.
        while (substr($bytes, $position, 4) === self::DIRECTORY_ENTRY && $position + 46 <= strlen($bytes)) {
            $nameLength = self::number($bytes, $position + 28, 2);
            if (str_ends_with(strtolower(substr($bytes, $position + 46, $nameLength)), '.fit')) {
                return self::entry($bytes, self::number($bytes, $position + 42, 4), self::number($bytes, $position + 20, 4), self::number($bytes, $position + 10, 2));
            }
            $position += 46 + $nameLength + self::number($bytes, $position + 30, 2) + self::number($bytes, $position + 32, 2);
        }

        return null;
    }

    private static function entry(string $bytes, int $offset, int $size, int $method): ?string
    {
        if ($offset + 30 > strlen($bytes)) {
            return null;
        }
        $start = $offset + 30 + self::number($bytes, $offset + 26, 2) + self::number($bytes, $offset + 28, 2);
        $data = substr($bytes, $start, $size);
        if ($method === 0) {
            return $data;
        }
        $inflated = $method === 8 ? @gzinflate($data, self::MAX_BYTES) : false;

        return $inflated === false ? null : $inflated;
    }

    private static function number(string $bytes, int $position, int $size): int
    {
        $value = 0;
        for ($i = 0; $i < $size && $position + $i < strlen($bytes); $i++) {
            $value |= ord($bytes[$position + $i]) << (8 * $i);
        }

        return $value;
    }
}
