<?php

namespace App\Domains\Calendar;

use App\Support\Sport;
use App\Support\Workout\DoneDays;
use App\Support\Workout\WorkoutText;
use Carbon\CarbonImmutable;

/**
 * Which calendar events the planning asks for, ported 1-to-1 from desiredEvents in hardlopen/backend/src/graph.js.
 * Key is `trainingId|day`; a hash of the event tells whether the stored event is still current.
 */
final class EventPlanner
{
    public const PAST_DAYS = 7;

    public const AHEAD_DAYS = 120;

    public const MARKER = 'Gepland met Hardlopen';

    private const WINDOWS_TZ = ['Europe/Amsterdam' => 'W. Europe Standard Time', 'Europe/Brussels' => 'Romance Standard Time', 'UTC' => 'UTC'];

    /**
     * @param  list<array<mixed, mixed>>  $trainings  sync records
     * @param  list<array<mixed, mixed>>  $history  sync records
     * @return array<string, array{day: string, event: array<string, mixed>, hash: string}>
     */
    public static function desired(array $trainings, array $history, string $today, string $timeZone, string $appUrl = ''): array
    {
        $from = self::addDays($today, -self::PAST_DAYS);
        $to = self::addDays($today, self::AHEAD_DAYS);
        $tz = self::WINDOWS_TZ[$timeZone] ?? $timeZone;

        $done = DoneDays::fromHistory($history, $timeZone);
        $out = [];
        foreach ($trainings as $training) {
            $id = $training['id'] ?? null;
            $items = $training['items'] ?? null;
            $planned = $training['plannedDates'] ?? null;
            if (($training['deleted'] ?? false) === true || ! is_string($id) || ! is_array($items) || ! is_array($planned)) {
                continue;
            }
            $times = is_array($training['plannedTimes'] ?? null) ? $training['plannedTimes'] : [];
            $total = WorkoutText::totalDuration(array_values($items));
            $minutes = max(30, (int) ceil($total / 60 / 15) * 15);
            $name = is_string($training['name'] ?? null) ? $training['name'] : '';
            $notes = is_string($training['notes'] ?? null) ? $training['notes'] : '';
            foreach ($planned as $day) {
                if (! is_string($day) || $day < $from || $day > $to) {
                    continue;
                }
                $key = $id.'|'.$day;
                $time = is_string($times[$day] ?? null) && preg_match('/^\d{2}:\d{2}$/', $times[$day]) === 1 ? $times[$day] : null;
                $lines = ['Duur: '.WorkoutText::duration($total), 'Opbouw: '.WorkoutText::outline(array_values($items)), $notes];
                $event = [
                    'subject' => self::subject(Sport::of($training), $name, $done->has($training, $day)),
                    'body' => self::body($lines, $appUrl, $id),
                    'start' => ['dateTime' => $time !== null ? self::wallPlus($day, $time, 0) : $day.'T00:00:00', 'timeZone' => $tz],
                    'end' => ['dateTime' => $time !== null ? self::wallPlus($day, $time, $minutes) : self::addDays($day, 1).'T00:00:00', 'timeZone' => $tz],
                    'isAllDay' => $time === null,
                    'showAs' => $time !== null ? 'busy' : 'free',
                    'isReminderOn' => false,
                ];
                $out[$key] = ['day' => $day, 'event' => $event, 'hash' => self::hash($event)];
            }
        }

        return $out;
    }

    /** "🏃 Hardlopen: 5 km rustig"; ✅ once it is done. */
    public static function subject(Sport $sport, string $name, bool $done): string
    {
        return self::icon($sport, $done).' '.$sport->label().': '.$name;
    }

    public static function icon(Sport $sport, bool $done): string
    {
        return $done ? '✅' : ($sport === Sport::Run ? '🏃' : '🏅');
    }

    /**
     * The training name of a subject made by {@see subject()}, or null for an event of somebody else. The sport is left out:
     * events from before the app knew other sports all say "Hardlopen".
     */
    public static function nameFromSubject(string $subject): ?string
    {
        $labels = implode('|', array_map(static fn (Sport $sport): string => $sport->label(), Sport::cases()));

        return preg_match("/^(?:🏃|🏅|✅) (?:{$labels}): (.*)$/us", $subject, $match) === 1 ? $match[1] : null;
    }

    public static function addDays(string $day, int $n): string
    {
        return CarbonImmutable::parse($day, 'UTC')->addDays($n)->format('Y-m-d');
    }

    /**
     * @param  list<string>  $lines
     * @return array{contentType: string, content: string}
     */
    private static function body(array $lines, string $appUrl, string $trainingId): array
    {
        $lines = array_values(array_filter($lines, static fn (string $line): bool => $line !== ''));
        if ($appUrl === '') {
            return ['contentType' => 'text', 'content' => implode("\n", [...$lines, '', self::MARKER])];
        }
        $link = rtrim($appUrl, '/').'/#/run/'.rawurlencode($trainingId);
        $html = '<p><a href="'.e($link).'">▶ Training openen in Hardlopen</a></p>';
        foreach ($lines as $line) {
            $html .= '<p>'.str_replace("\n", '<br>', e($line)).'</p>';
        }

        return ['contentType' => 'html', 'content' => $html.'<p><small>'.self::MARKER.'</small></p>'];
    }

    /** Wall clock plus minutes as "YYYY-MM-DDTHH:MM:00" (Graph computes in the given time zone). */
    private static function wallPlus(string $day, string $time, int $minutes): string
    {
        return CarbonImmutable::parse($day.' '.$time.':00', 'UTC')->addMinutes($minutes)->format('Y-m-d\TH:i:s');
    }

    /**
     * @param  array<string, mixed>  $event
     */
    private static function hash(array $event): string
    {
        return substr(rtrim(strtr(base64_encode(hash('sha256', json_encode($event, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), true)), '+/', '-_'), '='), 0, 16);
    }
}
