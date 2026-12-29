<?php

namespace App\Domains\Garmin;

use App\Domains\Integrations\IntegrationLog;
use Carbon\CarbonImmutable;

/**
 * Fetches the health data from the Garmin Personal API and stores it per day. Garmin limits the window of
 * a request (sleep 31 days, stress 28, body battery 31, daily summaries one year), so long ranges go in chunks.
 */
final class GarminSync
{
    private const TZ = 'Europe/Amsterdam';

    public function __construct(
        private readonly GarminClient $client,
        private readonly GarminDays $days,
        private readonly IntegrationLog $log,
    ) {}

    /** Fetches the last $days days up to and including today. Returns the number of day-records stored. */
    public function sync(int $days = 3): int
    {
        $days = max(1, min($days, 400));
        $end = CarbonImmutable::now(self::TZ)->startOfDay();
        $start = $end->subDays($days - 1);
        $stored = 0;

        foreach ($this->chunks($start, $end, 28) as [$from, $to]) {
            $stored += $this->store('sleep', $this->client->get('/sleep-service/sleep/dailySleepSummariesByDate', ['startDate' => $from, 'endDate' => $to]), 'calendarDate');
            $stored += $this->store('hrv', $this->hrvRows($this->client->get("/hrv-service/hrv/daily/{$from}/{$to}")), 'calendarDate');
            $stored += $this->store('stress', $this->client->get("/usersummary-service/stats/stress/daily/{$from}/{$to}"), 'calendarDate');
            $stored += $this->store('body_battery', $this->client->get('/wellness-service/wellness/bodyBattery/reports/daily', ['startDate' => $from, 'endDate' => $to]), 'date');
        }
        foreach ($this->chunks($start, $end, 365) as [$from, $to]) {
            $summaries = $this->client->get('/usersummary-service/v2/dailysummaries', ['startDate' => $from, 'endDate' => $to]);
            $stored += $this->store('summary', is_array($summaries) ? ($summaries['data'] ?? []) : [], 'calendarDate');
        }

        return $stored + $this->vo2max($start, $end);
    }

    /** Not every watch or account has a VO2max: an error on this part alone does not fail the rest. */
    private function vo2max(CarbonImmutable $start, CarbonImmutable $end): int
    {
        $stored = 0;
        try {
            foreach ($this->chunks($start, $end, 28) as [$from, $to]) {
                $rows = $this->client->get("/metrics-service/metrics/maxmet/daily/{$from}/{$to}");
                // Per sport; "generic" is the one from running and walking.
                $stored += $this->store('vo2max', is_array($rows) ? array_column($rows, 'generic') : [], 'calendarDate');
            }
        } catch (GarminException $e) {
            if ($e->errorCode !== 'garmin_error') {
                throw $e;
            }
            $this->log->write('garmin', 'warn', 'VO2max ophalen lukte niet: '.$e->getMessage());
        }

        return $stored;
    }

    /**
     * @return list<array{0: string, 1: string}>
     */
    private function chunks(CarbonImmutable $start, CarbonImmutable $end, int $max): array
    {
        $out = [];
        for ($from = $start; $from <= $end; $from = $from->addDays($max)) {
            $to = $from->addDays($max - 1);
            $out[] = [$from->format('Y-m-d'), ($to > $end ? $end : $to)->format('Y-m-d')];
        }

        return $out;
    }

    /**
     * @return list<mixed>
     */
    private function hrvRows(mixed $response): array
    {
        $rows = is_array($response) ? ($response['hrvSummaries'] ?? []) : [];

        return is_array($rows) ? array_values($rows) : [];
    }

    private function store(string $kind, mixed $rows, string $dateField): int
    {
        if (! is_array($rows)) {
            return 0;
        }
        $byDay = [];
        foreach ($rows as $row) {
            $day = is_array($row) ? ($row[$dateField] ?? null) : null;
            if (is_string($day) && preg_match('/^\d{4}-\d{2}-\d{2}/', $day) === 1) {
                $byDay[substr($day, 0, 10)] = $row;
            }
        }
        $this->days->put($kind, $byDay);

        return count($byDay);
    }
}
