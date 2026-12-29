<?php

namespace App\Domains\Garmin;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Integrations\IntegrationLog;
use App\Domains\Strava\StreamAnalysis;
use App\Support\Sync\RecordMeta;

/** Laps and per-second data (heart rate, route, height) of Garmin activities, from the recording of the watch. */
final class GarminDetails
{
    /** No new downloads after this many seconds, so a refresh stays within the job timeout. */
    private const MAX_SECONDS = 30;

    public function __construct(
        private readonly GarminClient $client,
        private readonly ActivityWriter $writer,
        private readonly IntegrationLog $log,
    ) {}

    /** Failures that hold for every next download as well. */
    private const STOP = ['not_connected', 'key_rejected', 'rate_limited', 'unreachable'];

    /** Newest first. One broken recording does not hold up the older ones; the next refresh tries it again. Returns how many were fetched. */
    public function fetchMissing(int $limit): int
    {
        $startedAt = RecordMeta::nowMs();
        $done = 0;
        $failed = [];
        foreach ($this->writer->withoutDetail($limit, 'garmin') as $id) {
            if (RecordMeta::nowMs() - $startedAt > self::MAX_SECONDS * 1000) {
                break;
            }
            try {
                $this->fetch($id);
                $done++;
            } catch (GarminException $e) {
                if (in_array($e->errorCode, self::STOP, true)) {
                    $this->log->write('garmin', 'warn', 'Details ophalen gestopt: '.$e->getMessage());
                    break;
                }
                $failed[$id] = $e->getMessage();
            }
        }
        if ($failed !== []) {
            $this->log->write('garmin', 'warn', 'Details ophalen lukte niet bij '.count($failed).' training(en), als eerste '.array_key_first($failed).': '.reset($failed));
        }

        return $done;
    }

    /**
     * For the analysis screen; fetched from Garmin when not stored yet.
     *
     * @return array{activity: array<string, mixed>, streams: array<mixed, mixed>|null}|null null when unknown
     */
    public function detail(string $id): ?array
    {
        $activity = $this->live($id);
        if ($activity === null) {
            return null;
        }
        if (($activity['detail'] ?? null) === null) {
            $this->fetch($id);
            $activity = $this->live($id) ?? $activity;
        }

        $streams = $this->writer->stream($id);
        // Stored before power was kept: read the recording once more. Without Garmin the stored analysis stays usable.
        if ($streams !== null && ! array_key_exists('pw', $streams) && is_array($activity['metrics'] ?? null) && isset($activity['metrics']['power'])) {
            try {
                $this->fetch($id);
                $activity = $this->live($id) ?? $activity;
                $streams = $this->writer->stream($id) ?? $streams;
            } catch (GarminException $e) {
                $this->log->write('garmin', 'warn', 'Vermogen ophalen lukte niet: '.$e->getMessage());
            }
        }

        return ['activity' => $activity, 'streams' => $streams];
    }

    private function fetch(string $id): void
    {
        $garminId = substr($id, 7);
        if (preg_match('/^\d{1,20}$/', $garminId) !== 1) {
            return;
        }
        $file = $this->client->download('/download-service/files/activity/'.$garminId);
        $activity = $this->live($id);
        if ($activity === null) {
            return;
        }
        $fit = $file === null ? null : FitArchive::extract($file);
        $startedAt = is_int($activity['startedAt'] ?? null) ? $activity['startedAt'] : 0;
        $elapsed = is_int($activity['elapsedTime'] ?? null) ? $activity['elapsedTime'] : 0;
        $read = $fit === null ? null : FitActivity::read($fit, $startedAt, $elapsed);
        $streams = $read['streams'] ?? null;
        if ($streams !== null) {
            $this->writer->putStream($id, $streams);
        }
        $efforts = $streams === null ? [] : StreamAnalysis::bestEfforts($streams);
        $updatedAt = $activity['updatedAt'] ?? null;
        $this->writer->write([[
            ...$activity,
            'updatedAt' => max(RecordMeta::nowMs(), (is_int($updatedAt) ? $updatedAt : 0) + 1),
            'laps' => $read['laps'] ?? null,
            'bestEfforts' => $efforts === [] ? ($activity['bestEfforts'] ?? null) : $efforts,
            'detail' => $streams === null ? 'none' : 'ok',
        ]]);
    }

    /**
     * @return array<string, mixed>|null
     */
    private function live(string $id): ?array
    {
        $activity = $this->writer->record($id);

        return $activity === null || ($activity['deleted'] ?? false) === true ? null : $activity;
    }
}
