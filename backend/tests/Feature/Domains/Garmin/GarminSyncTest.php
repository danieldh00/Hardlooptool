<?php

namespace Tests\Feature\Domains\Garmin;

use App\Domains\Garmin\GarminKey;
use App\Domains\Garmin\GarminRefresh;
use App\Domains\Garmin\SyncGarminJob;
use App\Domains\Integrations\IntegrationLog;
use App\Models\User;
use GuzzleHttp\Promise\PromiseInterface;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

final class GarminSyncTest extends TestCase
{
    use RefreshDatabase;

    private function connect(): void
    {
        app(GarminKey::class)->save(str_repeat('ab', 12), null);
    }

    /** A token as Garmin gives it, valid until 2100. */
    private static function jwt(): string
    {
        $part = static fn (string $json): string => rtrim(strtr(base64_encode($json), '+/', '-_'), '=');

        return $part('{"alg":"none"}').'.'.$part('{"exp":4102444800}').'.'.$part('signature');
    }

    /** Garmin's answer: the bare token as text, and 406 for a request that only accepts JSON. */
    private static function tokenAnswer(Request $request): PromiseInterface
    {
        return $request->hasHeader('Accept', 'application/json')
            ? Http::response('', 406)
            : Http::response(self::jwt()."\n", 200, ['Content-Type' => 'text/plain']);
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function fakeGarmin(array $overrides = []): void
    {
        $today = now('Europe/Amsterdam')->format('Y-m-d');
        Http::fake($overrides + [
            '*/personal-api-key/token' => self::tokenAnswer(...),
            '*/sleep-service/*' => Http::response([['calendarDate' => $today, 'sleepTimeSeconds' => 27000, 'deepSleepSeconds' => 5000, 'secret' => 'x', 'sleepNeed' => ['actual' => 470, 'baseline' => 480, 'deviceId' => 5]]]),
            '*/hrv-service/*' => Http::response(['hrvSummaries' => [['calendarDate' => $today, 'lastNightAvg' => 68, 'status' => 'BALANCED']]]),
            '*/stats/stress/*' => Http::response([['calendarDate' => $today, 'values' => ['overallStressLevel' => 31]]]),
            '*/bodyBattery/*' => Http::response([['date' => $today, 'charged' => 60, 'drained' => 45, 'bodyBatteryValuesArray' => [[1, 80]]]]),
            '*/maxmet/*' => Http::response([['generic' => ['calendarDate' => $today, 'vo2MaxPreciseValue' => 48.1], 'cycling' => null], ['generic' => null]]),
            '*/activitylist-service/*' => Http::response([]),
            '*/dailysummaries*' => Http::response(['data' => [['calendarDate' => $today, 'heartRate' => ['restingHeartRate' => 49], 'uuid' => 'u']]]),
        ]);
    }

    public function test_guest_gets_401(): void
    {
        $this->postJson('/api/garmin/sync')->assertUnauthorized();
        $this->getJson('/api/garmin/days?from=2026-12-01&to=2026-12-02')->assertUnauthorized();
    }

    public function test_sync_without_key_is_409(): void
    {
        $this->actingAs(User::factory()->create())->postJson('/api/garmin/sync')->assertStatus(409)->assertJsonPath('error', 'not_connected');
    }

    public function test_sync_stores_days_and_series_hides_unlisted_fields(): void
    {
        $this->connect();
        $this->fakeGarmin();
        $user = User::factory()->create();
        $today = now('Europe/Amsterdam')->format('Y-m-d');

        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 3])->assertOk()->assertJsonPath('stored', 6);
        $this->assertSame(6, DB::table('garmin_days')->count());

        $this->actingAs($user)->getJson("/api/garmin/days?from={$today}&to={$today}")->assertOk()
            ->assertJsonPath("kinds.sleep.{$today}.sleepTimeSeconds", 27000)
            ->assertJsonPath("kinds.hrv.{$today}.lastNightAvg", 68)
            ->assertJsonPath("kinds.stress.{$today}.values.overallStressLevel", 31)
            ->assertJsonPath("kinds.body_battery.{$today}.charged", 60)
            ->assertJsonPath("kinds.summary.{$today}.heartRate.restingHeartRate", 49)
            ->assertJsonPath("kinds.sleep.{$today}.sleepNeed", ['actual' => 470, 'baseline' => 480])
            ->assertJsonPath("kinds.vo2max.{$today}.vo2MaxPreciseValue", 48.1)
            ->assertJsonMissingPath("kinds.sleep.{$today}.secret")
            ->assertJsonMissingPath("kinds.summary.{$today}.uuid");
    }

    public function test_error_on_vo2max_does_not_fail_the_rest(): void
    {
        $this->connect();
        $this->fakeGarmin(['*/maxmet/*' => Http::response(null, 500)]);
        $this->actingAs(User::factory()->create())->postJson('/api/garmin/sync', ['days' => 3])->assertOk()->assertJsonPath('stored', 5);
    }

    public function test_kinds_without_data_are_empty_objects(): void
    {
        DB::table('garmin_days')->insert(['id' => (string) Str::uuid(), 'kind' => 'sleep', 'day' => '2026-12-01', 'payload' => '{"secret":1}', 'fetched_at' => now()]);
        $body = $this->actingAs(User::factory()->create())->getJson('/api/garmin/days?from=2026-12-01&to=2026-12-02')->assertOk()->getContent();
        $this->assertSame('{"from":"2026-12-01","to":"2026-12-02","kinds":{"sleep":{"2026-12-01":{}},"hrv":{},"stress":{},"body_battery":{},"summary":{},"vo2max":{}}}', $body);
    }

    public function test_answer_that_is_not_a_token_is_refused(): void
    {
        $this->connect();
        Http::fake(['*/personal-api-key/token' => Http::response('<html>Maintenance</html>')]);
        $this->actingAs(User::factory()->create())->postJson('/api/garmin/sync')->assertStatus(424)->assertJsonPath('error', 'garmin_error');
        Http::assertNotSent(fn (Request $request) => ! str_contains($request->url(), 'personal-api-key/token'));
    }

    public function test_second_sync_replaces_instead_of_duplicating(): void
    {
        $this->connect();
        $this->fakeGarmin();
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 1])->assertOk();
        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 1])->assertOk();
        $this->assertSame(6, DB::table('garmin_days')->count());
    }

    public function test_long_range_is_fetched_in_windows_of_28_days(): void
    {
        $this->connect();
        $this->fakeGarmin();
        $this->actingAs(User::factory()->create())->postJson('/api/garmin/sync', ['days' => 60])->assertOk();
        $sleepCalls = Http::recorded(fn (Request $request) => str_contains($request->url(), 'dailySleepSummariesByDate'));
        $this->assertCount(3, $sleepCalls);
    }

    public function test_rejected_key_gives_409(): void
    {
        $this->connect();
        Http::fake(['*/personal-api-key/token' => Http::response('', 401)]);
        $this->actingAs(User::factory()->create())->postJson('/api/garmin/sync')->assertStatus(409)->assertJsonPath('error', 'key_rejected');
    }

    public function test_range_is_validated(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->getJson('/api/garmin/days?from=2026-12-02&to=2026-12-01')->assertUnprocessable();
        $this->actingAs($user)->getJson('/api/garmin/days?from=2024-01-01&to=2026-12-01')->assertUnprocessable();
        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 999])->assertUnprocessable();
    }

    public function test_job_skips_without_key_and_logs_failure(): void
    {
        Http::fake();
        (new SyncGarminJob)->handle(app(GarminKey::class), app(GarminRefresh::class), app(IntegrationLog::class));
        Http::assertNothingSent();

        $this->connect();
        Http::fake(['*/personal-api-key/token' => Http::response('', 401)]);
        (new SyncGarminJob)->handle(app(GarminKey::class), app(GarminRefresh::class), app(IntegrationLog::class));
        $this->assertDatabaseHas('integration_log', ['provider' => 'garmin', 'level' => 'error']);
    }

    public function test_token_is_reused_within_its_lifetime(): void
    {
        $this->connect();
        $this->fakeGarmin();
        $this->actingAs(User::factory()->create())->postJson('/api/garmin/sync', ['days' => 1])->assertOk();
        $tokenCalls = Http::recorded(fn (Request $request) => str_contains($request->url(), 'personal-api-key/token'));
        $this->assertCount(1, $tokenCalls);
        Http::assertSent(fn (Request $request) => $request->hasHeader('Authorization', 'Bearer '.self::jwt()));
    }
}
