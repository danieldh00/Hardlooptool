<?php

namespace App\Domains\Calendar;

use App\Support\Workout\WorkoutText;
use Carbon\CarbonImmutable;

/**
 * The planning as an iCalendar feed (RFC 5545), ported 1-to-1 from buildCalendar in hardlopen/backend/src/ics.js.
 * Every planned day is an all-day event; subscribe to it in any calendar app. Read only.
 */
final class IcsFeed
{
    private const TIME_ZONE = 'Europe/Amsterdam';

    /** The token in the URL is derived from the application key: no extra setting, and a new key voids the old link. */
    public static function token(): string
    {
        $key = config('app.key');

        return substr(rtrim(strtr(base64_encode(hash_hmac('sha256', 'hardlopen-calendar-v1', is_string($key) ? $key : '', true)), '+/', '-_'), '='), 0, 32);
    }

    /**
     * @param  list<array<mixed, mixed>>  $trainings
     * @param  list<array<mixed, mixed>>  $history
     */
    public static function build(array $trainings, array $history): string
    {
        $done = [];
        foreach ($history as $h) {
            if (($h['deleted'] ?? false) !== true && is_numeric($h['startedAt'] ?? null) && is_string($h['trainingId'] ?? null)) {
                $done[$h['trainingId'].'|'.CarbonImmutable::createFromTimestampMs((int) $h['startedAt'], self::TIME_ZONE)->format('Y-m-d')] = true;
            }
        }
        $lines = [
            'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hardlopen//Planning//NL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
            'X-WR-CALNAME:Hardlopen', 'X-WR-TIMEZONE:'.self::TIME_ZONE, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
        ];
        $live = array_values(array_filter($trainings, static fn (array $t): bool => ($t['deleted'] ?? false) !== true && is_string($t['id'] ?? null)));
        usort($live, static fn (array $a, array $b): int => strcmp((string) $a['id'], (string) $b['id']));
        foreach ($live as $t) {
            $id = (string) $t['id'];
            $items = is_array($t['items'] ?? null) ? array_values($t['items']) : [];
            $notes = is_string($t['notes'] ?? null) ? $t['notes'] : '';
            $name = is_string($t['name'] ?? null) ? $t['name'] : '';
            $stamp = is_numeric($t['updatedAt'] ?? null) ? CarbonImmutable::createFromTimestampMs((int) $t['updatedAt'], 'UTC') : CarbonImmutable::now('UTC');
            foreach (is_array($t['plannedDates'] ?? null) ? $t['plannedDates'] : [] as $day) {
                if (! is_string($day)) {
                    continue;
                }
                $isDone = isset($done["{$id}|{$day}"]);
                $description = implode("\n", array_filter(['Duur: '.WorkoutText::duration(WorkoutText::totalDuration($items)), 'Opbouw: '.WorkoutText::outline($items), $notes], static fn (string $l): bool => $l !== ''));
                array_push(
                    $lines,
                    'BEGIN:VEVENT',
                    "UID:{$id}-".str_replace('-', '', $day).'@hardlopen',
                    'DTSTAMP:'.$stamp->format('Ymd\THis\Z'),
                    'DTSTART;VALUE=DATE:'.str_replace('-', '', $day),
                    'DTEND;VALUE=DATE:'.str_replace('-', '', EventPlanner::addDays($day, 1)),
                    'SUMMARY:'.self::escape(($isDone ? '✅' : '🏃').' '.$name),
                    'DESCRIPTION:'.self::escape($description),
                    'TRANSP:TRANSPARENT',
                    'END:VEVENT',
                );
            }
        }
        $lines[] = 'END:VCALENDAR';

        return implode("\r\n", array_map(self::fold(...), $lines))."\r\n";
    }

    /** Escapes text per RFC 5545 (backslash, semicolon, comma, line break). */
    public static function escape(string $value): string
    {
        return str_replace(['\\', ';', ',', "\r\n", "\r", "\n"], ['\\\\', '\;', '\,', '\n', '\n', '\n'], $value);
    }

    /** Folds lines over 75 octets (continuation starts with a space) without cutting a UTF-8 character. */
    public static function fold(string $line): string
    {
        $out = [];
        $current = '';
        $bytes = 0;
        foreach (mb_str_split($line) as $ch) {
            $len = strlen($ch);
            if ($bytes + $len > ($out === [] ? 75 : 74)) {
                $out[] = $current;
                $current = '';
                $bytes = 0;
            }
            $current .= $ch;
            $bytes += $len;
        }
        $out[] = $current;

        return implode("\r\n ", $out);
    }
}
