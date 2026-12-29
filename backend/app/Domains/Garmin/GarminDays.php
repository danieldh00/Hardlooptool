<?php

namespace App\Domains\Garmin;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Storage of the fetched Garmin data: one row per kind and day (table garmin_days). */
final class GarminDays
{
    public const KINDS = ['sleep', 'hrv', 'stress', 'body_battery', 'summary', 'vo2max'];

    /**
     * @param  array<string, array<mixed, mixed>>  $byDay  day (Y-m-d) => payload
     */
    public function put(string $kind, array $byDay): void
    {
        if ($byDay === []) {
            return;
        }
        $rows = [];
        foreach ($byDay as $day => $payload) {
            $rows[] = [
                'id' => (string) Str::uuid(),
                'kind' => $kind,
                'day' => $day,
                'payload' => json_encode($payload, JSON_THROW_ON_ERROR),
                'fetched_at' => now(),
            ];
        }
        foreach (array_chunk($rows, 200) as $chunk) {
            DB::table('garmin_days')->upsert($chunk, ['kind', 'day'], ['payload', 'fetched_at']);
        }
    }

    /**
     * @return array<string, array<string, mixed>> kind => day => payload
     */
    public function range(string $from, string $to): array
    {
        $out = array_fill_keys(self::KINDS, []);
        $rows = DB::table('garmin_days')->select(['kind', 'day', 'payload'])
            ->whereBetween('day', [$from, $to])->orderBy('day')->get();
        foreach ($rows as $row) {
            if (is_string($row->kind) && is_string($row->payload) && is_string($row->day) && array_key_exists($row->kind, $out)) {
                $out[$row->kind][substr($row->day, 0, 10)] = json_decode($row->payload, true);
            }
        }

        return $out;
    }

    /** Last day on which the watch measured something; Garmin also has a summary for days without the watch. */
    public function latestMeasuredDay(): ?string
    {
        $day = DB::table('garmin_days')->where('kind', 'summary')->whereRaw("payload #>> '{heartRate,restingValue}' is not null")->max('day');

        return is_string($day) ? substr($day, 0, 10) : null;
    }
}
