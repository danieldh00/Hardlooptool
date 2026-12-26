<?php

namespace App\Domains\Activities;

/**
 * A GPS line in compact text: per point the change in latitude, longitude (1e-5 degrees) and seconds, as the
 * variable-length numbers of the encoded polyline format. Counterpart: `frontend/src/domain/tracks.ts`.
 */
final class TrackLine
{
    /** Metres between two points; long rides get wider steps so that a line never has more than MAX_POINTS. */
    private const STEP = 15.0;

    private const MAX_POINTS = 1200;

    /**
     * @param  array<mixed, mixed>  $stream  compact stream {t, d, ll, ...}
     * @return string empty when there is no usable GPS
     */
    public static function fromStream(array $stream): string
    {
        $t = $stream['t'] ?? null;
        $d = $stream['d'] ?? null;
        $ll = $stream['ll'] ?? null;
        if (! is_array($t) || ! is_array($d) || ! is_array($ll) || count($ll) < 2 || count($ll) !== count($t) || count($t) !== count($d)) {
            return '';
        }
        $last = count($t) - 1;
        $step = max(self::STEP, (self::num($d[$last] ?? 0) - self::num($d[0] ?? 0)) / self::MAX_POINTS);
        $points = [];
        $next = -INF;
        for ($i = 0; $i <= $last; $i++) {
            $at = self::num($d[$i] ?? 0);
            $pair = $ll[$i] ?? null;
            if (($at < $next && $i !== $last) || ! is_array($pair)) {
                continue;
            }
            $points[] = [self::num($pair[0] ?? 0), self::num($pair[1] ?? 0), (int) self::num($t[$i] ?? 0)];
            $next = $at + $step;
        }

        return count($points) < 2 ? '' : self::encode($points);
    }

    /**
     * @param  list<array{float, float, int}>  $points
     */
    public static function encode(array $points): string
    {
        $out = '';
        $previous = [0, 0, 0];
        foreach ($points as [$lat, $lon, $seconds]) {
            $now = [(int) round($lat * 1e5), (int) round($lon * 1e5), $seconds];
            foreach ($now as $i => $value) {
                $out .= self::number($value - $previous[$i]);
            }
            $previous = $now;
        }

        return $out;
    }

    private static function number(int $value): string
    {
        $value = $value < 0 ? ~($value << 1) : $value << 1;
        $out = '';
        while ($value >= 0x20) {
            $out .= chr((0x20 | ($value & 0x1F)) + 63);
            $value >>= 5;
        }

        return $out.chr(($value & 0x1F) + 63);
    }

    private static function num(mixed $value): float
    {
        return is_numeric($value) ? (float) $value : 0.0;
    }
}
