<?php

namespace App\Domains\People;

use App\Support\Sport;
use XMLReader;

/**
 * Reads the GPX file of one Apple Watch workout, as WorkoutGPX hands it to the Shortcuts app: a track with a segment per recorded
 * piece, and per point the place, time, height and heart rate. Pure functions, no I/O.
 *
 * @phpstan-import-type Found from WorkoutFinder
 *
 * @phpstan-type Point array{at: int, lat: float, lon: float, alt: float|null, hr: int|null, segment: int}
 */
final class WorkoutFile
{
    /** Apps that write the workouts of the owner of the iPhone into the same Apple Health. */
    private const FOREIGN_SOURCES = ['garmin', 'strava'];

    private const MAX_BYTES = 8_000_000;

    private const MAX_POINTS = 100_000;

    /** Points kept: one per second for well over an hour, wider steps for a longer workout. */
    private const KEPT_POINTS = 5000;

    /** Metres. GPS jitters a little on every point; counting only larger moves keeps that out of the distance. */
    private const MOVE = 5.0;

    private const EARTH_RADIUS = 6_371_000.0;

    /**
     * @return Found
     *
     * @throws UnreadableSamples
     */
    public static function read(string $gpx): array
    {
        if (strlen($gpx) > self::MAX_BYTES) {
            throw new UnreadableSamples('Het GPX-bestand is te groot.');
        }
        [$points, $type, $source] = self::parse($gpx);
        foreach (self::FOREIGN_SOURCES as $word) {
            if (str_contains(mb_strtolower($source), $word)) {
                throw new UnreadableSamples('De laatste training in Gezondheid is niet van de Watch en is overgeslagen.');
            }
        }
        $heart = array_values(array_filter(array_column($points, 'hr'), static fn (?int $hr): bool => $hr !== null));
        if (count($points) < 2 || $points[count($points) - 1]['at'] <= $points[0]['at']) {
            throw new UnreadableSamples('Het GPX-bestand bevat geen route met tijden.');
        }
        if ($heart === []) {
            throw new UnreadableSamples('Er zit geen hartslag in het GPX-bestand. Geef WorkoutGPX toegang tot Hartslag en zet sensorgegevens aan bij de instellingen van die app.');
        }

        return self::workout($points, $heart, Sport::fromProvider($type));
    }

    /**
     * @return array{list<Point>, string, string} the points in order of time, the type and the source of the track
     *
     * @throws UnreadableSamples
     */
    private static function parse(string $gpx): array
    {
        // GPX has no document type. Refusing one keeps entities, and what they can point at, out of the parser.
        if (trim($gpx) === '' || stripos($gpx, '<!DOCTYPE') !== false) {
            throw new UnreadableSamples('Er kwam geen GPX-bestand mee. Kies in de opdracht bij het veld gpx de uitkomst van WorkoutGPX.');
        }
        $before = libxml_use_internal_errors(true);
        try {
            $reader = XMLReader::XML($gpx, null, LIBXML_NONET | LIBXML_COMPACT);
            if (! $reader instanceof XMLReader) {
                throw new UnreadableSamples('Het GPX-bestand is niet leesbaar.');
            }
            $points = [];
            $type = $source = '';
            $segment = 0;
            $point = null;
            while ($reader->read()) {
                $name = $reader->localName;
                if ($name === 'trkpt' && $reader->nodeType === XMLReader::END_ELEMENT) {
                    if ($point !== null && $point['at'] > 0) {
                        $points[] = $point;
                    }
                    $point = null;
                }
                if ($reader->nodeType !== XMLReader::ELEMENT) {
                    continue;
                }
                if ($name === 'trkseg') {
                    $segment++;
                } elseif ($name === 'trkpt') {
                    [$lat, $lon] = [$reader->getAttribute('lat'), $reader->getAttribute('lon')];
                    $valid = is_numeric($lat) && is_numeric($lon) && abs((float) $lat) <= 90 && abs((float) $lon) <= 180;
                    $point = $valid ? ['at' => 0, 'lat' => (float) $lat, 'lon' => (float) $lon, 'alt' => null, 'hr' => null, 'segment' => $segment] : null;
                    if (count($points) >= self::MAX_POINTS) {
                        throw new UnreadableSamples('Het GPX-bestand is te groot.');
                    }
                } elseif ($point !== null) {
                    $point = self::with($point, $name, $reader);
                } elseif ($points === [] && $name === 'type') {
                    $type = $reader->readString();
                } elseif ($points === [] && $name === 'src') {
                    $source = $reader->readString();
                }
            }
            if (libxml_get_errors() !== []) {
                throw new UnreadableSamples('Het GPX-bestand is niet leesbaar.');
            }
        } finally {
            libxml_clear_errors();
            libxml_use_internal_errors($before);
        }
        usort($points, static fn (array $a, array $b): int => $a['at'] <=> $b['at']);

        return [$points, $type, $source];
    }

    /**
     * @param  Point  $point
     * @return Point
     */
    private static function with(array $point, string $name, XMLReader $reader): array
    {
        if ($name === 'time') {
            $at = strtotime($reader->readString());
            $point['at'] = $at === false ? 0 : $at;
        } elseif ($name === 'ele') {
            $value = $reader->readString();
            $point['alt'] = is_numeric($value) ? round((float) $value, 1) : null;
        } elseif ($name === 'hr') {
            $value = $reader->readString();
            $point['hr'] = is_numeric($value) && $value >= 30 && $value <= 240 ? (int) round((float) $value) : null;
        }

        return $point;
    }

    /**
     * @param  non-empty-list<Point>  $points
     * @param  non-empty-list<int>  $heart
     * @return Found
     */
    private static function workout(array $points, array $heart, Sport $sport): array
    {
        $start = $points[0]['at'];
        $end = $points[count($points) - 1]['at'];
        $step = max(1, (int) ceil(($end - $start) / self::KEPT_POINTS));
        $streams = ['t' => [], 'd' => [], 'hr' => [], 'alt' => [], 'll' => []];
        $meters = 0.0;
        $from = $points[0];
        $next = $start;
        foreach ($points as $index => $point) {
            if ($point['segment'] !== $from['segment']) {
                // Nothing was recorded during the pause between two pieces, so that stretch does not count.
                $from = $point;
            }
            $moved = self::meters($from, $point);
            if ($moved >= self::MOVE || $index === count($points) - 1) {
                $meters += $moved;
                $from = $point;
            }
            if ($point['at'] < $next) {
                continue;
            }
            $next = $point['at'] + $step;
            $streams['t'][] = $point['at'] - $start;
            $streams['d'][] = round($meters, 1);
            $streams['hr'][] = $point['hr'];
            $streams['alt'][] = $point['alt'];
            $streams['ll'][] = [round($point['lat'], 6), round($point['lon'], 6)];
        }

        return [
            'start' => $start,
            'end' => $end,
            'sport' => $sport->value,
            'distance' => (int) round($meters),
            'avgHr' => (int) round(array_sum($heart) / count($heart)),
            'maxHr' => max($heart),
            'streams' => $streams,
        ];
    }

    /**
     * @param  Point  $a
     * @param  Point  $b
     */
    private static function meters(array $a, array $b): float
    {
        $lat = deg2rad($b['lat'] - $a['lat']);
        $lon = deg2rad($b['lon'] - $a['lon']);
        $h = sin($lat / 2) ** 2 + cos(deg2rad($a['lat'])) * cos(deg2rad($b['lat'])) * sin($lon / 2) ** 2;

        return 2 * self::EARTH_RADIUS * asin(min(1.0, sqrt($h)));
    }
}
