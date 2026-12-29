<?php

namespace App\Domains\Activities;

/**
 * What only the watch knows about an activity. Values outside the range are left out: a watch sends 0 or a
 * nonsense value for what it did not measure.
 */
final class ActivityMetrics
{
    /** Key => [lowest, highest, decimals]. */
    private const NUMBERS = [
        'trainingLoad' => [1, 3000, 0],
        // Garmin's scale from 0 to 5.
        'aerobicEffect' => [0, 5, 1],
        'anaerobicEffect' => [0, 5, 1],
        // Watts.
        'power' => [1, 3000, 0],
        'maxPower' => [1, 5000, 0],
        // Centimetres, milliseconds, centimetres and a percentage of the step length.
        'strideLength' => [20, 300, 0],
        'groundContact' => [50, 1000, 0],
        'verticalOscillation' => [1, 30, 1],
        'verticalRatio' => [1, 30, 1],
        // Points of Body Battery between start and end.
        'batteryChange' => [-100, 100, 0],
    ];

    /**
     * @return array<string, int|float|string>|null null when nothing usable is left
     */
    public static function clean(mixed $input): ?array
    {
        if (! is_array($input)) {
            return null;
        }
        $out = [];
        foreach (self::NUMBERS as $key => [$low, $high, $decimals]) {
            $value = $input[$key] ?? null;
            if (is_numeric($value) && (float) $value >= $low && (float) $value <= $high) {
                $out[$key] = $decimals === 0 ? (int) round((float) $value) : round((float) $value, $decimals);
            }
        }
        $label = $input['effectLabel'] ?? null;
        if (is_string($label) && preg_match('/^[A-Z0-9_]{1,40}$/D', $label) === 1 && $label !== 'UNKNOWN') {
            $out['effectLabel'] = $label;
        }

        return $out === [] ? null : $out;
    }
}
