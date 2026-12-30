<?php

namespace Tests\Feature\Domains\Garmin;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Activities\DuplicateActivities;
use App\Domains\Activities\HealthImporter;
use App\Domains\Activities\HiddenActivities;
use App\Domains\Garmin\GarminActivities;
use App\Domains\Garmin\GarminKey;
use App\Domains\Garmin\GarminRefresh;
use App\Domains\Garmin\SyncGarminJob;
use App\Domains\History\HistoryCollection;
use App\Domains\Integrations\IntegrationLog;
use App\Domains\Integrations\IntegrationStore;
use App\Domains\Strava\StravaConfig;
use App\Domains\Strava\StravaSync;
use App\Domains\Sync\ServerWriter;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Tests\TestCase;

final class GarminActivitiesTest extends TestCase
{
    use RefreshDatabase;

    /** Two hours ago, on a whole second. */
    private int $start;

    /** @var list<array<string, mixed>> */
    private array $garmin = [];

    /** @var list<array<string, mixed>> */
    private array $strava = [];

    /** @var array<string, mixed>|null */
    private ?array $stravaStreams = null;

    private ?string $file = null;

    /** @var array<int, int> status of the download per Garmin id */
    private array $broken = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->start = (time() - 7200) * 1000;
        app(GarminKey::class)->save(str_repeat('ab', 12), null);
        app(StravaConfig::class)->save('12345', str_repeat('ab', 20));
        app(IntegrationStore::class)->put('strava', [
            'accessToken' => 'access', 'refreshToken' => 'refresh', 'expiresAt' => (time() + 3600) * 1000,
            'athlete' => ['id' => 99, 'name' => 'Test Loper'], 'lastSync' => 0, 'shoes' => [],
        ]);
        Http::fake(function (Request $request) {
            $url = $request->url();

            return match (true) {
                str_contains($url, 'personal-api-key/token') => Http::response('e30.'.rtrim(base64_encode('{"exp":'.(time() + 86_400).'}'), '=').'.sig', 200, ['Content-Type' => 'text/plain']),
                str_contains($url, 'activitylist-service') => Http::response(array_slice($this->garmin, self::number($request->data()['start'] ?? 0), self::number($request->data()['limit'] ?? 99))),
                str_contains($url, 'download-service') && isset($this->broken[basename($url)]) => Http::response(null, $this->broken[basename($url)]),
                str_contains($url, 'download-service') => $this->file === null ? Http::response(null, 404) : Http::response($this->file),
                str_contains($url, '/streams') && $this->stravaStreams !== null => Http::response($this->stravaStreams),
                str_contains($url, '/athlete/activities') => Http::response(($request->data()['page'] ?? 0) == 1 ? $this->strava : []),
                str_contains($url, 'www.strava.com') => Http::response(null, 404),
                default => Http::response([]),
            };
        });
    }

    private static function number(mixed $value): int
    {
        return is_numeric($value) ? (int) $value : 0;
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function garminRun(int $id = 700, array $overrides = []): array
    {
        return $overrides + [
            'activityId' => $id, 'activityName' => 'Ochtendloop', 'activityType' => ['typeId' => 1, 'typeKey' => 'running'], 'isParent' => false,
            'beginTimestamp' => $this->start, 'startTimeGMT' => gmdate('Y-m-d H:i:s', intdiv($this->start, 1000)),
            'distance' => 5012.4, 'duration' => 1800.9, 'movingDuration' => 1790.2, 'elapsedDuration' => 1850.7, 'elevationGain' => 21.4,
            'averageHR' => 151.6, 'maxHR' => 172.0, 'calories' => 402.3, 'averageRunningCadenceInStepsPerMinute' => 164.2,
            'fastestSplit_1000' => 331.4, 'fastestSplit_5000' => 1788.2, 'fastestSplit_400' => 10.0,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function stravaRun(int $offsetSeconds = 0, string $sport = 'Run', int $elapsed = 1850): array
    {
        return [
            'id' => 111, 'name' => 'Strava-loop', 'sport_type' => $sport, 'start_date' => gmdate('Y-m-d\TH:i:s\Z', intdiv($this->start, 1000) + $offsetSeconds),
            'distance' => 5010, 'moving_time' => $elapsed, 'elapsed_time' => $elapsed,
        ];
    }

    /**
     * @return list<string>
     */
    private function live(): array
    {
        return array_values(array_map(static fn (mixed $id): string => is_string($id) ? $id : '', DB::table('activities')->where('deleted', false)->orderBy('legacy_id')->pluck('legacy_id')->all()));
    }

    /**
     * @param  array<string, mixed>  $record
     */
    private function putHistory(array $record): void
    {
        $history = app(HistoryCollection::class);
        app(ServerWriter::class)->write($history, [$history->clean($record + ['updatedAt' => $this->start, 'name' => 'Training', 'startedAt' => $this->start, 'elapsed' => 1800, 'planned' => 1800, 'completed' => true])]);
    }

    public function test_activity_is_stored_with_the_values_the_app_expects(): void
    {
        $this->garmin = [$this->garminRun()];
        $this->actingAs(User::factory()->create())->postJson('/api/garmin/sync', ['days' => 7])->assertOk()->assertJsonPath('activities', 1);

        $activity = app(ActivityWriter::class)->record('garmin-700');
        $this->assertNotNull($activity);
        $this->assertSame('garmin', $activity['source']);
        $this->assertSame('Run', $activity['sport']);
        $this->assertSame($this->start, $activity['startedAt']);
        $this->assertSame(5012, $activity['distance']);
        $this->assertSame(1790, $activity['movingTime']);
        $this->assertSame(1851, $activity['elapsedTime']);
        $this->assertSame(152, $activity['avgHr']);
        $this->assertSame(402, $activity['calories']);
        // One leg per minute, as Strava counts.
        $this->assertSame(82, $activity['avgCadence']);
        // The 400 m split is a GPS jump.
        $this->assertSame([1000 => 331, 5000 => 1788], $activity['bestEfforts']);
    }

    public function test_other_sports_legs_and_start_without_timestamp(): void
    {
        $this->garmin = [
            $this->garminRun(1, ['isParent' => true, 'activityType' => ['typeKey' => 'multi_sport']]),
            $this->garminRun(2, ['activityType' => ['typeKey' => 'lap_swimming'], 'activityName' => null, 'beginTimestamp' => null]),
            $this->garminRun(3, ['activityType' => ['typeKey' => 'strength_training'], 'movingDuration' => 0, 'beginTimestamp' => $this->start + 3_600_000]),
            $this->garminRun(4, ['beginTimestamp' => null, 'startTimeGMT' => null]),
            $this->garminRun(5, ['activityType' => ['typeKey' => 'bouldering'], 'beginTimestamp' => $this->start - 3_600_000]),
        ];
        $this->assertSame(3, app(GarminActivities::class)->sync(3));
        $this->assertSame(['garmin-2', 'garmin-3', 'garmin-5'], $this->live());
        $swim = app(ActivityWriter::class)->record('garmin-2');
        $this->assertSame('Swim', $swim['sport'] ?? null);
        $this->assertSame('Zwemmen', $swim['name'] ?? null);
        $this->assertSame($this->start, $swim['startedAt'] ?? null);
        $this->assertNull($swim['bestEfforts'] ?? null);
        $strength = app(ActivityWriter::class)->record('garmin-3');
        $this->assertSame('WeightTraining', $strength['sport'] ?? null);
        $this->assertSame(1801, $strength['movingTime'] ?? null);
    }

    public function test_unchanged_activity_is_not_sent_to_the_devices_again(): void
    {
        $this->garmin = [$this->garminRun()];
        $this->assertSame(1, app(GarminActivities::class)->sync(3));
        $before = DB::table('activities')->value('changed_at');
        $this->assertSame(0, app(GarminActivities::class)->sync(3));
        $this->assertSame($before, DB::table('activities')->value('changed_at'));

        $this->garmin = [$this->garminRun(overrides: ['activityName' => 'Nieuwe naam'])];
        $this->assertSame(1, app(GarminActivities::class)->sync(3));
        $this->assertSame('Nieuwe naam', app(ActivityWriter::class)->record('garmin-700')['name'] ?? null);
    }

    public function test_strava_activity_with_details_stays_when_garmin_comes_later(): void
    {
        $this->garmin = [$this->garminRun()];
        $this->strava = [$this->stravaRun()];
        $this->stravaStreams = ['time' => ['data' => [0, 100, 200]], 'distance' => ['data' => [0, 400, 800]]];
        app(StravaSync::class)->sync();
        $this->assertSame(0, app(GarminActivities::class)->sync(3));
        $this->assertSame(['strava-111'], $this->live());
        $this->assertSame(1, DB::table('activities')->count());
    }

    /** @return array<string, mixed> */
    private function metrics(): array
    {
        return [
            'activityTrainingLoad' => 142.6, 'aerobicTrainingEffect' => 3.14, 'anaerobicTrainingEffect' => 0.4, 'trainingEffectLabel' => 'AEROBIC_BASE', 'avgPower' => 262.0, 'maxPower' => 410.0,
            'avgStrideLength' => 108.3, 'avgGroundContactTime' => 248.7, 'avgVerticalOscillation' => 9.12, 'avgVerticalRatio' => 8.4, 'differenceBodyBattery' => -18,
        ];
    }

    private const EXPECTED_METRICS = [
        'power' => 262, 'maxPower' => 410, 'effectLabel' => 'AEROBIC_BASE', 'strideLength' => 108, 'trainingLoad' => 143, 'aerobicEffect' => 3.1, 'batteryChange' => -18,
        'groundContact' => 249, 'verticalRatio' => 8.4, 'anaerobicEffect' => 0.4, 'verticalOscillation' => 9.1,
    ];

    public function test_metrics_of_the_watch_are_stored_and_nonsense_is_left_out(): void
    {
        $this->garmin = [$this->garminRun(700, $this->metrics()), $this->garminRun(701, ['beginTimestamp' => $this->start - 86_400_000, 'avgPower' => 0, 'avgGroundContactTime' => 99_999, 'trainingEffectLabel' => '<b>'])];
        app(GarminActivities::class)->sync(3);
        $this->assertEquals(self::EXPECTED_METRICS, app(ActivityWriter::class)->record('garmin-700')['metrics'] ?? null);
        $this->assertArrayNotHasKey('metrics', app(ActivityWriter::class)->record('garmin-701') ?? []);
        $this->assertSame(0, app(GarminActivities::class)->sync(3));
    }

    public function test_metrics_are_added_to_the_strava_copy_that_stays(): void
    {
        $this->garmin = [$this->garminRun(700, $this->metrics())];
        $this->strava = [$this->stravaRun()];
        $this->stravaStreams = ['time' => ['data' => [0, 100, 200]], 'distance' => ['data' => [0, 400, 800]]];
        app(StravaSync::class)->sync();
        app(GarminActivities::class)->sync(3);
        $this->assertSame(['strava-111'], $this->live());
        $activity = app(ActivityWriter::class)->record('strava-111');
        $this->assertEquals(self::EXPECTED_METRICS, $activity['metrics'] ?? null);
        $this->assertSame('ok', $activity['detail'] ?? null);

        // Neither the next Garmin sync nor the next Strava sync changes that.
        $changedAt = $activity['changedAt'] ?? null;
        app(GarminActivities::class)->sync(3);
        $this->assertSame($changedAt, app(ActivityWriter::class)->record('strava-111')['changedAt'] ?? null);
        app(StravaSync::class)->sync();
        $this->assertEquals(self::EXPECTED_METRICS, app(ActivityWriter::class)->record('strava-111')['metrics'] ?? null);
    }

    public function test_recording_from_before_power_was_kept_is_read_again_once(): void
    {
        $this->useRecording();
        $this->garmin = [$this->garminRun(700, $this->metrics())];
        $this->runJob();
        $writer = app(ActivityWriter::class);
        $streams = $writer->stream('garmin-700') ?? [];
        $this->assertArrayHasKey('pw', $streams);
        unset($streams['pw']);
        $writer->putStream('garmin-700', $streams);
        $downloads = static fn (): int => Http::recorded(static fn (Request $request): bool => str_contains($request->url(), 'download-service'))->count();
        $before = $downloads();
        $user = User::factory()->create();

        // Without an answer from Garmin the stored analysis is still there.
        $this->broken = [700 => 500];
        $this->actingAs($user)->getJson('/api/activities/garmin-700/detail')->assertOk()->assertJsonCount(572, 'streams.t');
        $this->broken = [];
        $this->getJson('/api/activities/garmin-700/detail')->assertOk();
        $this->getJson('/api/activities/garmin-700/detail')->assertOk();
        $this->assertSame($before + 2, $downloads());
    }

    public function test_garmin_replaces_a_strava_activity_without_details_and_keeps_the_link(): void
    {
        app(ActivityWriter::class)->write([['id' => 'strava-111', 'updatedAt' => $this->start, 'sport' => 'Run', 'startedAt' => $this->start, 'elapsedTime' => 1850]]);
        $this->putHistory(['id' => 'auto-strava-111', 'trainingId' => 'preset-x', 'activityId' => 'strava-111', 'note' => 'ging goed']);
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);

        $this->assertSame(['garmin-700'], $this->live());
        $run = app(HistoryCollection::class)->find('auto-strava-111');
        $this->assertSame('garmin-700', $run['activityId'] ?? null);
        $this->assertSame('ging goed', $run['note'] ?? null);
        $this->assertSame(1, DB::table('history')->count());
    }

    public function test_strava_after_garmin_is_not_stored(): void
    {
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);
        // The sport was changed in Strava: the start is the same, so it still is the same training.
        $this->strava = [$this->stravaRun(sport: 'Workout')];
        app(StravaSync::class)->sync();
        app(StravaSync::class)->sync();
        app(GarminActivities::class)->sync(3);
        $this->assertSame(['garmin-700'], $this->live());
        $this->assertSame(1, DB::table('activities')->count());
    }

    public function test_link_the_user_removed_stays_removed(): void
    {
        app(ActivityWriter::class)->write([['id' => 'strava-111', 'updatedAt' => $this->start, 'sport' => 'Run', 'startedAt' => $this->start, 'elapsedTime' => 1850]]);
        $history = app(HistoryCollection::class);
        app(ServerWriter::class)->write($history, [$history->clean(['id' => 'auto-strava-111', 'updatedAt' => $this->start, 'deleted' => true])]);
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);
        $this->assertTrue($history->find('auto-garmin-700')['deleted'] ?? false);
    }

    public function test_run_is_linked_to_a_planned_training_once(): void
    {
        $today = now('Europe/Amsterdam')->setTimestamp(intdiv($this->start, 1000))->format('Y-m-d');
        $this->actingAs(User::factory()->create())->postJson('/api/sync', ['trainings' => [[
            'id' => 'training-1', 'updatedAt' => $this->start, 'name' => 'Rustige duurloop', 'plannedDates' => [$today],
            'items' => [['type' => 'step', 'id' => 'step-1', 'kind' => 'run', 'duration' => 1800]],
        ]]])->assertOk();
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);
        $this->strava = [$this->stravaRun()];
        app(StravaSync::class)->sync();
        app(GarminActivities::class)->sync(3);

        $linked = DB::table('history')->where('deleted', false)->get(['legacy_id', 'activity_ref']);
        $this->assertCount(1, $linked);
        $this->assertSame('garmin-700', $linked->first()?->activity_ref);
    }

    public function test_run_linked_to_the_wrong_training_moves_to_the_planned_one(): void
    {
        $user = User::factory()->create();
        $day = now('Europe/Amsterdam')->setTimestamp(intdiv($this->start, 1000))->format('Y-m-d');
        $this->actingAs($user)->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => $this->start, 'activeProgram' => 'souplesse5k']]])->assertOk();
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);
        $this->assertSame('preset-sp5k2-w1-t1', app(HistoryCollection::class)->find('auto-garmin-700')['trainingId'] ?? null);

        // The planning was made before the run, on a phone that was offline until now.
        $this->actingAs($user)->postJson('/api/sync', ['trainings' => [[
            'id' => 'coach-1', 'updatedAt' => $this->start - 86_400_000, 'name' => '5 km wk 2: 6 × 400 m', 'plannedDates' => [$day], 'planId' => 'plan-1',
            'items' => [['type' => 'step', 'id' => 'step-1', 'kind' => 'run', 'duration' => 1800]],
        ]]])->assertOk();
        app(GarminActivities::class)->sync(3);

        $record = app(HistoryCollection::class)->find('auto-garmin-700');
        $this->assertSame(['coach-1', '5 km wk 2: 6 × 400 m', 'garmin-700'], array_map(static fn (string $key): mixed => $record[$key] ?? null, ['trainingId', 'name', 'activityId']));
        $this->assertSame(1, DB::table('history')->where('deleted', false)->count());
    }

    public function test_run_of_the_phone_that_arrives_after_the_watch_is_counted_once(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => $this->start, 'activeProgram' => 'souplesse5k']]])->assertOk();
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);
        $this->assertSame('preset-sp5k2-w1-t1', app(HistoryCollection::class)->find('auto-garmin-700')['trainingId'] ?? null);

        $this->actingAs($user)->postJson('/api/sync', ['history' => [[
            'id' => 'phone-run-1', 'updatedAt' => $this->start, 'trainingId' => 'preset-sp5k2-w1-t1', 'name' => 'Week 1', 'startedAt' => $this->start + 60_000, 'elapsed' => 1840, 'planned' => 2055, 'completed' => true,
        ]]])->assertOk();
        app(GarminActivities::class)->sync(3);
        app(GarminActivities::class)->sync(3);

        $this->assertSame(['phone-run-1'], DB::table('history')->where('deleted', false)->pluck('legacy_id')->all());
        $this->assertTrue(app(HistoryCollection::class)->find('auto-garmin-700')['deleted'] ?? false);
    }

    public function test_different_trainings_close_together_both_stay(): void
    {
        // A false start of a minute and, two minutes later, the real run.
        $this->garmin = [$this->garminRun(701, ['duration' => 60, 'movingDuration' => 60, 'elapsedDuration' => 60])];
        $this->strava = [$this->stravaRun(offsetSeconds: 120)];
        app(StravaSync::class)->sync();
        app(GarminActivities::class)->sync(3);
        $this->assertSame(['garmin-701', 'strava-111'], $this->live());

        // Another sport two minutes later is another training as well.
        $this->garmin = [$this->garminRun(702, ['activityType' => ['typeKey' => 'strength_training']])];
        app(GarminActivities::class)->sync(3);
        $this->assertContains('garmin-702', $this->live());
    }

    public function test_recording_of_a_phone_a_minute_later_is_the_same_training(): void
    {
        $this->garmin = [$this->garminRun()];
        $this->strava = [$this->stravaRun(offsetSeconds: 70, elapsed: 1700)];
        app(GarminActivities::class)->sync(3);
        app(StravaSync::class)->sync();
        $this->assertSame(['garmin-700'], $this->live());
    }

    public function test_apple_health_copy_gives_way_to_garmin(): void
    {
        app(ActivityWriter::class)->write([['id' => 'health-abc123', 'updatedAt' => $this->start, 'source' => 'health', 'sport' => 'Run', 'startedAt' => $this->start + 60_000]]);
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);
        $this->assertSame(['garmin-700'], $this->live());
        $this->assertSame(0, app(DuplicateActivities::class)->resolve());
    }

    public function test_job_reads_the_whole_history_once(): void
    {
        for ($i = 0; $i < 130; $i++) {
            $this->garmin[] = $this->garminRun(1000 + $i, ['beginTimestamp' => $this->start - $i * 86_400_000]);
        }
        $run = static fn () => (new SyncGarminJob)->handle(app(GarminKey::class), app(GarminRefresh::class), app(IntegrationLog::class));
        $run();
        $this->assertSame(130, DB::table('activities')->count());
        $run();
        $calls = Http::recorded(static fn (Request $request): bool => str_contains($request->url(), 'activitylist-service'));
        $withoutRange = $calls->filter(static fn (array $call): bool => ! array_key_exists('startDate', $call[0]->data()));
        $this->assertCount(2, $withoutRange);

        app(GarminKey::class)->remove();
        $this->assertNull(app(IntegrationStore::class)->get(GarminActivities::STORE));
    }

    public function test_detail_of_a_garmin_activity_never_asks_strava(): void
    {
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);
        $this->actingAs(User::factory()->create())->getJson('/api/activities/garmin-700/detail')->assertOk()
            ->assertJsonPath('activity.source', 'garmin')->assertJsonPath('activity.detail', 'none')->assertJsonPath('streams', null);
        Http::assertNotSent(static fn (Request $request): bool => str_contains($request->url(), 'strava.com'));
        $this->assertSame([], app(ActivityWriter::class)->withoutDetail(5));
    }

    public function test_refresh_adds_laps_route_and_records_from_the_recording(): void
    {
        $file = file_get_contents(base_path('tests/Fixtures/garmin/run.zip'));
        $this->assertIsString($file);
        $this->file = $file;
        $this->garmin = [$this->garminRun()];
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 3])->assertOk();

        $detail = $this->actingAs($user)->getJson('/api/activities/garmin-700/detail')->assertOk()
            ->assertJsonPath('activity.detail', 'ok')->assertJsonCount(2, 'activity.laps')->assertJsonPath('activity.bestEfforts.400', 133);
        $this->assertCount(572, (array) $detail->json('streams.ll'));

        // The next refresh keeps the details and does not download the file again.
        $this->garmin = [$this->garminRun(overrides: ['activityName' => 'Nieuwe naam'])];
        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 3])->assertOk();
        $activity = app(ActivityWriter::class)->record('garmin-700');
        $this->assertSame('Nieuwe naam', $activity['name'] ?? null);
        $this->assertSame('ok', $activity['detail'] ?? null);
        $this->assertCount(2, (array) ($activity['laps'] ?? null));
        $this->assertCount(1, Http::recorded(static fn (Request $request): bool => str_contains($request->url(), 'download-service')));
    }

    public function test_opening_an_activity_fetches_its_recording(): void
    {
        $file = file_get_contents(base_path('tests/Fixtures/garmin/run.zip'));
        $this->assertIsString($file);
        $this->file = $file;
        $this->garmin = [$this->garminRun()];
        app(GarminActivities::class)->sync(3);
        $this->actingAs(User::factory()->create())->getJson('/api/activities/garmin-700/detail')->assertOk()->assertJsonPath('activity.detail', 'ok');
        $this->getJson('/api/activities/garmin-999999/detail')->assertNotFound();
    }

    public function test_strava_status_tells_what_is_still_missing(): void
    {
        app(ActivityWriter::class)->write([['id' => 'strava-111', 'updatedAt' => $this->start, 'sport' => 'Run', 'startedAt' => $this->start]]);
        $this->actingAs(User::factory()->create())->getJson('/api/strava/status')->assertOk()
            ->assertJsonPath('historyDone', false)->assertJsonPath('withoutDetail', 1);
    }

    public function test_failing_activities_do_not_block_the_health_data(): void
    {
        $lock = Cache::lock(StravaSync::LOCK, 120);
        $this->assertTrue($lock->get());
        $this->garmin = [$this->garminRun()];
        // Waiting for the lock moves the clock instead of taking 20 seconds.
        $this->freezeTime();
        Sleep::fake(syncWithCarbon: true);
        try {
            $this->actingAs(User::factory()->create())->postJson('/api/garmin/sync', ['days' => 1])->assertStatus(409)->assertJsonPath('error', 'busy');
        } finally {
            $lock->release();
        }
        Http::assertSent(static fn (Request $request): bool => str_contains($request->url(), 'sleep-service'));
    }

    private function runJob(): void
    {
        (new SyncGarminJob)->handle(app(GarminKey::class), app(GarminRefresh::class), app(IntegrationLog::class));
    }

    private function useRecording(): void
    {
        $file = file_get_contents(base_path('tests/Fixtures/garmin/run.zip'));
        $this->assertIsString($file);
        $this->file = $file;
    }

    public function test_cropped_training_gets_its_details_again(): void
    {
        $this->useRecording();
        $this->garmin = [$this->garminRun()];
        $this->runJob();
        app(ActivityWriter::class)->write([[...(app(ActivityWriter::class)->record('garmin-700') ?? []), 'updatedAt' => time() * 1000 + 5000, 'bestEfforts' => [10000 => 3600]]]);

        // A few metres of correction is no reason to download again.
        $this->garmin = [$this->garminRun(overrides: ['distance' => 5030.0])];
        app(GarminActivities::class)->sync(3);
        $this->assertSame([], app(ActivityWriter::class)->withoutDetail(5, 'garmin'));

        $this->garmin = [$this->garminRun(overrides: ['distance' => 2000.0, 'elapsedDuration' => 700.0, 'fastestSplit_5000' => null])];
        app(GarminActivities::class)->sync(3);
        $activity = app(ActivityWriter::class)->record('garmin-700');
        $this->assertSame(['garmin-700'], app(ActivityWriter::class)->withoutDetail(5, 'garmin'));
        $this->assertNull($activity['laps'] ?? null);
        $this->assertSame([1000 => 331], $activity['bestEfforts'] ?? null);
        $this->runJob();
        $this->assertSame([], app(ActivityWriter::class)->withoutDetail(5, 'garmin'));
    }

    public function test_hidden_training_stays_away_in_every_import_and_comes_back_whole(): void
    {
        $this->useRecording();
        $this->garmin = [$this->garminRun()];
        $this->runJob();
        $user = User::factory()->create();
        $before = app(ActivityWriter::class)->record('garmin-700');
        $this->actingAs($user)->postJson('/api/activities/garmin-700/hide')->assertOk();
        $this->postJson('/api/activities/garmin-700/hide')->assertNotFound();

        $tombstone = app(ActivityWriter::class)->record('garmin-700');
        $this->assertTrue($tombstone['deleted'] ?? false);
        $this->assertGreaterThan($before['updatedAt'] ?? 0, $tombstone['updatedAt'] ?? 0);
        $this->assertGreaterThan($before['changedAt'] ?? 0, $tombstone['changedAt'] ?? 0);

        $this->strava = [$this->stravaRun()];
        $this->runJob();
        app(StravaSync::class)->sync();
        app(HealthImporter::class)->import([['startedAt' => $this->start, 'elapsedTime' => 1800]]);
        $this->assertSame([], $this->live());
        $this->getJson('/api/activities/hidden')->assertOk()->assertJsonCount(1, 'activities')->assertJsonPath('activities.0.id', 'garmin-700')->assertJsonPath('activities.0.name', 'Ochtendloop');

        $this->postJson('/api/activities/garmin-700/restore')->assertOk();
        $this->postJson('/api/activities/garmin-700/restore')->assertNotFound();
        $after = app(ActivityWriter::class)->record('garmin-700');
        $this->assertNotNull($after);
        $this->assertEquals(array_diff_key($before ?? [], ['updatedAt' => 0, 'changedAt' => 0]), array_diff_key($after, ['updatedAt' => 0, 'changedAt' => 0]));
        $this->assertSame([], app(HiddenActivities::class)->all());
    }

    public function test_hiding_needs_a_session(): void
    {
        $this->getJson('/api/activities/hidden')->assertUnauthorized();
        $this->postJson('/api/activities/garmin-700/hide')->assertUnauthorized();
        $this->postJson('/api/activities/garmin-700/restore')->assertUnauthorized();
        $this->actingAs(User::factory()->create())->postJson('/api/activities/garmin-700/hide')->assertNotFound();
    }

    public function test_broken_recording_does_not_hold_up_the_others(): void
    {
        $this->useRecording();
        $this->garmin = [$this->garminRun(701), $this->garminRun(702, ['beginTimestamp' => $this->start - 86_400_000]), $this->garminRun(703, ['beginTimestamp' => $this->start - 2 * 86_400_000])];
        $this->broken = [701 => 500, 702 => 403];
        $this->runJob();
        $writer = app(ActivityWriter::class);
        $this->assertNull($writer->record('garmin-701')['detail'] ?? null);
        $this->assertNull($writer->record('garmin-702')['detail'] ?? null);
        $this->assertSame('ok', $writer->record('garmin-703')['detail'] ?? null);

        // At the limit of Garmin every next download fails too.
        $this->broken = [701 => 429];
        $before = Http::recorded(static fn (Request $request): bool => str_contains($request->url(), 'download-service'))->count();
        $this->runJob();
        $this->assertSame($before + 1, Http::recorded(static fn (Request $request): bool => str_contains($request->url(), 'download-service'))->count());
    }

    public function test_job_asks_for_everything_since_the_last_complete_refresh(): void
    {
        $this->runJob();
        $this->travel(10)->days();
        $this->runJob();
        $this->runJob();
        $from = Http::recorded(static fn (Request $request): bool => str_contains($request->url(), 'activitylist-service') && isset($request->data()['startDate']))
            ->map(static fn (array $call): mixed => $call[0]->data()['startDate'])->values()->all();
        $day = static fn (int $back): string => now('Europe/Amsterdam')->subDays($back)->format('Y-m-d');
        $this->assertSame([$day(12), $day(2)], $from);
    }
}
