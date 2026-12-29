<?php

namespace App\Domains\Garmin;

/** The stored days as the app shows them: only the fields the charts use, never the raw API documents. */
final class GarminSeries
{
    private const FIELDS = [
        'sleep' => ['sleepTimeSeconds', 'deepSleepSeconds', 'lightSleepSeconds', 'remSleepSeconds', 'awakeSleepSeconds', 'avgHeartRate', 'averageSpO2Value', 'averageRespirationValue', 'avgSleepStress', 'sleepScores', 'sleepNeed'],
        'hrv' => ['weeklyAvg', 'lastNightAvg', 'lastNight5MinHigh', 'baseline', 'status'],
        'stress' => ['values'],
        'body_battery' => ['charged', 'drained', 'bodyBatteryValuesArray'],
        'summary' => ['heartRate', 'stress', 'bodyBattery', 'movement', 'calories', 'intensityMinutes', 'respiration', 'pulseOx'],
        'vo2max' => ['vo2MaxPreciseValue', 'vo2MaxValue'],
    ];

    public function __construct(private readonly GarminDays $days) {}

    /**
     * Every kind and day is an object, so that an empty one becomes {} in JSON and not [], which the app refuses.
     *
     * @return array{from: string, to: string, kinds: array<string, object>}
     */
    public function range(string $from, string $to): array
    {
        $kinds = [];
        foreach ($this->days->range($from, $to) as $kind => $byDay) {
            $days = [];
            foreach ($byDay as $day => $payload) {
                $days[$day] = (object) self::pick($kind, $payload);
            }
            $kinds[$kind] = (object) $days;
        }

        return ['from' => $from, 'to' => $to, 'kinds' => $kinds];
    }

    /**
     * @return array<mixed, mixed>
     */
    private static function pick(string $kind, mixed $payload): array
    {
        $fields = is_array($payload) ? array_intersect_key($payload, array_flip(self::FIELDS[$kind] ?? [])) : [];
        // Minutes of sleep needed; the rest of this document is about the account and the watch.
        if (is_array($fields['sleepNeed'] ?? null)) {
            $fields['sleepNeed'] = array_intersect_key($fields['sleepNeed'], ['actual' => true, 'baseline' => true]);
        }

        return $fields;
    }
}
