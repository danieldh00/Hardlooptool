<?php

namespace App\Domains\Garmin;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Activities\DuplicateActivities;
use App\Domains\Activities\HiddenActivities;
use App\Domains\Integrations\IntegrationLog;
use App\Domains\Integrations\IntegrationStore;
use App\Domains\Strava\AutoLinkService;
use App\Domains\Strava\StravaSync;
use App\Domains\Strava\StreamAnalysis;
use App\Support\Sport;
use App\Support\Sync\InvalidRecord;
use App\Support\Sync\RecordMeta;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;

/**
 * Fetches the activities of every sport from the Garmin Personal API into the activities collection (id `garmin-<id>`).
 * Garmin is the main source; a training that Strava delivered with details before is not stored again (DuplicateActivities).
 */
final class GarminActivities
{
    private const TZ = 'Europe/Amsterdam';

    private const PAGE = 100;

    private const MAX_PAGES = 50;

    /** Remembers that the whole history was read once; forgotten with the key. */
    public const STORE = 'garmin-activities';

    private const LOCK_WAIT_SECONDS = 20;

    /** Smaller differences come from Garmin correcting a height or a last second, not from the user cropping the training. */
    private const CROPPED_METRES = 50;

    private const CROPPED_SECONDS = 15;

    /** Name in the app (ActivityMetrics) => name at Garmin. */
    private const METRICS = [
        'trainingLoad' => 'activityTrainingLoad',
        'aerobicEffect' => 'aerobicTrainingEffect',
        'anaerobicEffect' => 'anaerobicTrainingEffect',
        'effectLabel' => 'trainingEffectLabel',
        'power' => 'avgPower',
        'maxPower' => 'maxPower',
        'strideLength' => 'avgStrideLength',
        'groundContact' => 'avgGroundContactTime',
        'verticalOscillation' => 'avgVerticalOscillation',
        'verticalRatio' => 'avgVerticalRatio',
        'batteryChange' => 'differenceBodyBattery',
    ];

    public function __construct(
        private readonly GarminClient $client,
        private readonly ActivityWriter $writer,
        private readonly DuplicateActivities $duplicates,
        private readonly HiddenActivities $hidden,
        private readonly AutoLinkService $autoLink,
        private readonly IntegrationStore $store,
        private readonly IntegrationLog $log,
    ) {}

    /** The last $days days up to and including today. Returns the number of activities added or changed. */
    public function sync(int $days): int
    {
        $today = CarbonImmutable::now(self::TZ);

        return $this->import(['startDate' => $today->subDays(max(1, $days) - 1)->format('Y-m-d'), 'endDate' => $today->format('Y-m-d')]);
    }

    /** The whole history the first time after connecting, the last $days days after that. */
    public function syncInBackground(int $days): int
    {
        if (($this->store->get(self::STORE)['historyDone'] ?? false) === true) {
            return $this->sync($days);
        }
        $stored = $this->import([]);
        $this->store->put(self::STORE, ['historyDone' => true]);

        return $stored;
    }

    /**
     * @param  array<string, string>  $range
     */
    private function import(array $range): int
    {
        // Fetch first, so the lock is only held while storing.
        $records = $this->fetch($range);
        if ($records === []) {
            return 0;
        }
        $lock = Cache::lock(StravaSync::LOCK, 120);
        try {
            $lock->block(self::LOCK_WAIT_SECONDS);
        } catch (LockTimeoutException) {
            throw new GarminException('Strava wordt net bijgewerkt. Probeer het zo opnieuw.', 409, 'busy');
        }
        try {
            return $this->store($records);
        } finally {
            $lock->release();
        }
    }

    /**
     * @param  array<string, string>  $range
     * @return array<string, array<string, mixed>> raw activity records by client id
     */
    private function fetch(array $range): array
    {
        $records = [];
        for ($page = 0; $page < self::MAX_PAGES; $page++) {
            $list = $this->client->get('/activitylist-service/activities/search/activities', [
                ...$range,
                'start' => $page * self::PAGE,
                'limit' => self::PAGE,
                'sortBy' => 'startLocal',
                'sortOrder' => 'desc',
                // Strava has the legs of a triathlon as separate activities: take the legs and skip the whole.
                'excludeChildren' => 'false',
            ]);
            if (! is_array($list) || $list === []) {
                break;
            }
            foreach ($list as $raw) {
                $record = is_array($raw) ? self::record($raw) : null;
                if ($record !== null) {
                    $records[$record['id']] = $record;
                }
            }
            if (count($list) < self::PAGE) {
                break;
            }
        }

        return $records;
    }

    /**
     * @param  array<string, array<string, mixed>>  $records
     */
    private function store(array $records): int
    {
        $existing = $this->writer->existing(array_keys($records));
        $stored = $this->writer->starts();
        $hidden = $this->hidden->all();
        $changed = [];
        foreach ($records as $id => $record) {
            $known = $existing[$id] ?? null;
            $live = $known !== null && ! $known['deleted'];
            if ($live && $known['detail'] !== null && ! self::isCropped($known, $record)) {
                $record = [...$record, 'laps' => $known['laps'], 'bestEfforts' => $known['bestEfforts'], 'detail' => $known['detail']];
            }
            try {
                $clean = $this->writer->clean([...$record, 'updatedAt' => max(RecordMeta::nowMs(), ($known['updatedAt'] ?? 0) + 1)]);
            } catch (InvalidRecord) {
                continue;
            }
            if ($live) {
                if ($this->isUnchanged($id, $clean)) {
                    continue;
                }
            } else {
                $start = DuplicateActivities::start($clean);
                if (DuplicateActivities::isHidden($start, $hidden)) {
                    continue;
                }
                $holder = DuplicateActivities::holder('strava', $start, $stored);
                if ($holder !== null) {
                    $this->addMetrics($holder, $clean['metrics'] ?? null);

                    continue;
                }
            }
            $changed[] = $clean;
        }
        foreach (array_chunk($changed, 200) as $chunk) {
            $this->writer->write($chunk);
        }
        $this->duplicates->resolve();
        $this->link();

        return count($changed);
    }

    /** The Strava copy of a training stays, but only Garmin knows the load, power and running form. */
    private function addMetrics(string $id, mixed $metrics): void
    {
        $known = $this->writer->record($id);
        if ($metrics === null || $known === null || ($known['metrics'] ?? null) == $metrics) {
            return;
        }
        $updatedAt = $known['updatedAt'] ?? null;
        $this->writer->write([[...$known, 'updatedAt' => max(RecordMeta::nowMs(), (is_int($updatedAt) ? $updatedAt : 0) + 1), 'metrics' => $metrics]]);
    }

    /**
     * Whether the training was cropped in Garmin Connect since its details were stored: those are then fetched again.
     *
     * @param  array{startedAt: int, distance: int, elapsed: int, ...}  $known
     * @param  array<string, mixed>  $record
     */
    private static function isCropped(array $known, array $record): bool
    {
        $gap = static fn (string $key, int $before): float => abs((is_numeric($record[$key] ?? null) ? (float) $record[$key] : 0.0) - $before);

        return $gap('startedAt', $known['startedAt']) > self::CROPPED_SECONDS * 1000
            || $gap('distance', $known['distance']) > self::CROPPED_METRES
            || $gap('elapsedTime', $known['elapsed']) > self::CROPPED_SECONDS;
    }

    /** A new run is linked to the suggested training; a failure here never breaks the sync. */
    private function link(): void
    {
        try {
            $this->autoLink->run();
        } catch (\Throwable $e) {
            $this->log->write('garmin', 'warn', 'Na de sync: automatisch koppelen mislukt ('.get_class($e).').');
        }
    }

    /**
     * Rewriting the same data every hour would send it to every device again.
     *
     * @param  array<string, mixed>  $clean
     */
    private function isUnchanged(string $id, array $clean): bool
    {
        $current = $this->writer->record($id);
        foreach ($clean as $key => $value) {
            if ($key !== 'updatedAt' && ($current[$key] ?? null) != $value) {
                return false;
            }
        }

        return $current !== null;
    }

    /**
     * One activity of the Garmin list (SummarizedActivityDTO) as an activity record; null for the whole of a
     * multisport activity and for entries without an id or start.
     *
     * @param  array<mixed, mixed>  $raw
     * @return (array{id: string}&array<string, mixed>)|null
     */
    private static function record(array $raw): ?array
    {
        $garminId = $raw['activityId'] ?? null;
        $startedAt = self::startedAt($raw);
        if (! is_scalar($garminId) || preg_match('/^\d{1,20}$/', (string) $garminId) !== 1 || $startedAt === null || ($raw['isParent'] ?? $raw['parent'] ?? false) === true) {
            return null;
        }
        $type = is_array($raw['activityType'] ?? null) ? ($raw['activityType']['typeKey'] ?? null) : null;
        $type = is_string($type) ? $type : '';
        $kind = self::kind($type);
        $name = $raw['activityName'] ?? null;
        $duration = self::positive($raw, 'duration');

        return [
            'id' => 'garmin-'.$garminId,
            'source' => 'garmin',
            'name' => is_string($name) && trim($name) !== '' ? $name : $kind->label(),
            'sport' => self::providerName($type, $kind),
            'startedAt' => $startedAt,
            'distance' => self::positive($raw, 'distance'),
            'movingTime' => self::positive($raw, 'movingDuration') ?? $duration,
            'elapsedTime' => self::positive($raw, 'elapsedDuration') ?? $duration,
            'elevation' => self::positive($raw, 'elevationGain'),
            'avgHr' => self::positive($raw, 'averageHR'),
            'maxHr' => self::positive($raw, 'maxHR'),
            'avgCadence' => self::cadence($raw, $kind),
            'calories' => self::positive($raw, 'calories'),
            'description' => $raw['description'] ?? null,
            'metrics' => self::metrics($raw),
            'bestEfforts' => $kind === Sport::Run ? self::bestEfforts($raw) : null,
        ];
    }

    /**
     * @param  array<mixed, mixed>  $raw
     */
    private static function startedAt(array $raw): ?int
    {
        $begin = self::positive($raw, 'beginTimestamp');
        if ($begin !== null) {
            return (int) $begin;
        }
        $gmt = $raw['startTimeGMT'] ?? null;
        $seconds = is_string($gmt) ? strtotime($gmt.' UTC') : false;

        return $seconds === false || $seconds <= 0 ? null : $seconds * 1000;
    }

    private static function kind(string $type): Sport
    {
        // Garmin's keys for these runs do not contain "running".
        return in_array($type, ['virtual_run', 'ultra_run', 'obstacle_run'], true) ? Sport::Run : Sport::fromProvider($type);
    }

    /** The name Strava uses for the sport: the rest of the app (run statistics, records) knows those. */
    private static function providerName(string $type, Sport $kind): string
    {
        return match (true) {
            $type === 'trail_running' => 'TrailRun',
            $type === 'virtual_run' => 'VirtualRun',
            $kind === Sport::Run => 'Run',
            $kind === Sport::Ride => 'Ride',
            $kind === Sport::Swim => 'Swim',
            $kind === Sport::Walk => 'Walk',
            $kind === Sport::Hike => 'Hike',
            $kind === Sport::Strength => 'WeightTraining',
            default => $type === '' ? 'Workout' : $type,
        };
    }

    /**
     * Strava counts one leg per minute on foot and the app stores that; Garmin counts both.
     *
     * @param  array<mixed, mixed>  $raw
     */
    private static function cadence(array $raw, Sport $kind): ?float
    {
        if (in_array($kind, [Sport::Run, Sport::Walk, Sport::Hike], true)) {
            $steps = self::positive($raw, 'averageRunningCadenceInStepsPerMinute');

            return $steps === null ? null : $steps / 2;
        }

        return $kind === Sport::Ride ? self::positive($raw, 'averageBikingCadenceInRevPerMinute') : null;
    }

    /**
     * ActivityCleaner checks the values.
     *
     * @param  array<mixed, mixed>  $raw
     * @return array<string, mixed>
     */
    private static function metrics(array $raw): array
    {
        return array_map(static fn (string $key): mixed => $raw[$key] ?? null, self::METRICS);
    }

    /**
     * Fastest time in seconds per distance, for the distances the app keeps records of.
     *
     * @param  array<mixed, mixed>  $raw
     * @return array<int, int>|null
     */
    private static function bestEfforts(array $raw): ?array
    {
        $out = [];
        foreach (StreamAnalysis::EFFORT_DISTANCES as $meters) {
            $seconds = self::positive($raw, 'fastestSplit_'.$meters);
            // Faster than 2:00 per km is a GPS jump, as in StreamAnalysis.
            if ($seconds !== null && $seconds * 1000 >= $meters * 120) {
                $out[$meters] = (int) round($seconds);
            }
        }

        return $out === [] ? null : $out;
    }

    /**
     * @param  array<mixed, mixed>  $raw
     */
    private static function positive(array $raw, string $key): ?float
    {
        $value = $raw[$key] ?? null;

        return is_numeric($value) && (float) $value > 0 ? (float) $value : null;
    }
}
