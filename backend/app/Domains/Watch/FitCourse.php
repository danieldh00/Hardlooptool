<?php

namespace App\Domains\Watch;

use App\Domains\Garmin\FitFile;

/** A route as a FIT course, to follow on the map of a Garmin watch. */
final class FitCourse
{
    /** Seconds per km. A course needs times; this only sets the pace of the watch's virtual partner. */
    private const PACE = 360;

    /** More points make the transfer over Bluetooth slow, without a better line. */
    private const MAX_POINTS = 1000;

    private const SEMICIRCLES = 2 ** 31 / 180;

    private const EARTH_RADIUS = 6_371_000;

    private const START = 0;

    private const STOP_ALL = 4;

    /**
     * @param  non-empty-list<array{float, float}>  $points  latitude and longitude
     */
    public static function encode(string $name, array $points, int $madeAt): string
    {
        $start = max(0, $madeAt - FitFile::EPOCH);
        $track = [];
        $meters = 0.0;
        $seconds = 0;
        foreach ($points as $i => $point) {
            if ($i > 0) {
                $meters += self::distance($points[$i - 1], $point);
                $seconds = max($seconds + 1, (int) round($meters * self::PACE / 1000));
            }
            $track[] = [$seconds, $meters, (int) round($point[0] * self::SEMICIRCLES), (int) round($point[1] * self::SEMICIRCLES)];
        }
        $track = self::thin($track, $meters);
        [$first, $last] = [$track[0], $track[count($track) - 1]];

        $label = FitWriter::text($name);
        $fit = (new FitWriter)
            ->add(0, FitWorkout::fileId(6, $madeAt, $label))
            ->add(31, [4 => [FitWriter::ENUM, 1], 5 => $label])
            ->add(FitFile::LAP, [
                FitFile::TIMESTAMP => [FitWriter::UINT32, $start + $last[0]], 2 => [FitWriter::UINT32, $start],
                3 => [FitWriter::SINT32, $first[2]], 4 => [FitWriter::SINT32, $first[3]], 5 => [FitWriter::SINT32, $last[2]], 6 => [FitWriter::SINT32, $last[3]],
                7 => [FitWriter::UINT32, $last[0] * 1000], 8 => [FitWriter::UINT32, $last[0] * 1000], 9 => [FitWriter::UINT32, (int) round($last[1] * 100)],
            ])
            ->add(21, self::timer($start, self::START));
        foreach ($track as [$at, $far, $lat, $lon]) {
            $fit->add(FitFile::RECORD, [
                FitFile::TIMESTAMP => [FitWriter::UINT32, $start + $at], 0 => [FitWriter::SINT32, $lat], 1 => [FitWriter::SINT32, $lon],
                5 => [FitWriter::UINT32, (int) round($far * 100)],
            ]);
        }

        return $fit->add(21, self::timer($start + $last[0], self::STOP_ALL))->file();
    }

    /**
     * @return array<int, array{int, int}>
     */
    private static function timer(int $at, int $what): array
    {
        return [FitFile::TIMESTAMP => [FitWriter::UINT32, $at], 0 => [FitWriter::ENUM, 0], 1 => [FitWriter::ENUM, $what]];
    }

    /**
     * Leaves out points that lie close together. The first and the last stay; distances were measured before this.
     *
     * @param  non-empty-list<array{int, float, int, int}>  $track
     * @return non-empty-list<array{int, float, int, int}>
     */
    private static function thin(array $track, float $meters): array
    {
        if (count($track) <= self::MAX_POINTS) {
            return $track;
        }
        $gap = $meters / (self::MAX_POINTS - 2);
        $last = array_pop($track);
        $kept = [$track[0] ?? $last];
        foreach ($track as $point) {
            if ($gap <= $point[1] - $kept[count($kept) - 1][1]) {
                $kept[] = $point;
            }
        }
        $kept[] = $last;

        return $kept;
    }

    /**
     * @param  array{float, float}  $a
     * @param  array{float, float}  $b
     */
    private static function distance(array $a, array $b): float
    {
        $lat = deg2rad($b[0] - $a[0]);
        $lon = deg2rad($b[1] - $a[1]);
        $h = sin($lat / 2) ** 2 + cos(deg2rad($a[0])) * cos(deg2rad($b[0])) * sin($lon / 2) ** 2;

        return 2 * self::EARTH_RADIUS * asin(min(1.0, sqrt($h)));
    }
}
