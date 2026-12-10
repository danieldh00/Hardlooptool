<?php

namespace App\Domains\Admin\Summary;

use DateTimeImmutable;
use DateTimeZone;

/**
 * Calendar days as 'YYYY-MM-DD' strings in a time zone, like Stats.dayOf, addDays and weekStart of the previous app
 * (the server runs in UTC, so a zone is always given).
 */
final class SummaryCalendar
{
    /**
     * The calendar day of a moment (epoch ms) in a time zone.
     */
    public static function dayOf(int|float $ms, string $timeZone): string
    {
        return (new DateTimeImmutable('@'.(int) floor($ms / 1000)))->setTimezone(new DateTimeZone($timeZone))->format('Y-m-d');
    }

    /**
     * Calendar arithmetic through UTC midnight: no trouble with daylight saving time.
     */
    public static function addDays(string $day, int $days): string
    {
        $date = new DateTimeImmutable($day.' 00:00:00', new DateTimeZone('UTC'));

        return $date->modify(sprintf('%+d days', $days))->format('Y-m-d');
    }

    /**
     * The Monday of the week a day falls in.
     */
    public static function weekStart(string $day): string
    {
        $weekday = (int) (new DateTimeImmutable($day.' 00:00:00', new DateTimeZone('UTC')))->format('N');

        return self::addDays($day, -($weekday - 1));
    }
}
