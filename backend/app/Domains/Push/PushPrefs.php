<?php

namespace App\Domains\Push;

/** What the user wants to be notified about. Defaults and cleaning ported from cleanPrefs in notify.js. */
final class PushPrefs
{
    public const DEFAULTS = ['trainingDay' => true, 'dayTime' => '08:00', 'weekly' => true, 'weeklyTime' => '19:00', 'load' => true];

    /**
     * @param  array<mixed, mixed>|null  $input
     * @param  array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}  $base
     * @return array{trainingDay: bool, dayTime: string, weekly: bool, weeklyTime: string, load: bool}
     */
    public static function clean(?array $input, array $base = self::DEFAULTS): array
    {
        $out = $base;
        if ($input === null) {
            return $out;
        }
        foreach (['trainingDay', 'weekly', 'load'] as $key) {
            if (is_bool($input[$key] ?? null)) {
                $out[$key] = $input[$key];
            }
        }
        foreach (['dayTime', 'weeklyTime'] as $key) {
            if (is_string($input[$key] ?? null) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $input[$key]) === 1) {
                $out[$key] = $input[$key];
            }
        }

        return $out;
    }
}
