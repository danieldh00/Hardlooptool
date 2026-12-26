<?php

namespace Tests\Feature\Domains\Garmin;

use App\Domains\Garmin\GarminKey;
use App\Domains\Garmin\GarminRefresh;
use App\Domains\Garmin\SyncGarminJob;
use App\Domains\Integrations\IntegrationLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class GarminSyncTest extends TestCase
{
    use RefreshDatabase;

    private function connect(): void
    {
        app(GarminKey::class)->save(str_repeat('ab', 12), null);
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function fakeGarmin(array $overrides = []): void
    {
        $today = now('Europe/Amsterdam')->format('Y-m-d');
        Http::fake($overrides + [
            '*/personal-api-key/token' => Http::response(['access_token' => 'tok-1', 'expires_in' => 86400]),
            '*/sleep-service/*' => Http::response([['calendarDate' => $today, 'sleepTimeSeconds' => 27000, 'deepSleepSeconds' => 5000, 'secret' => 'x']]),
            '*/hrv-service/*' => Http::response(['hrvSummaries' => [['calendarDate' => $today, 'lastNightAvg' => 68, 'status' => 'BALANCED']]]),
            '*/stats/stress/*' => Http::response([['calendarDate' => $today, 'values' => ['overallStressLevel' => 31]]]),
            '*/bodyBattery/*' => Http::response([['date' => $today, 'charged' => 60, 'drained' => 45, 'bodyBatteryValuesArray' => [[1, 80]]]]),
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

        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 3])->assertOk()->assertJsonPath('stored', 5);
        $this->assertSame(5, DB::table('garmin_days')->count());

        $this->actingAs($user)->getJson("/api/garmin/days?from={$today}&to={$today}")->assertOk()
            ->assertJsonPath("kinds.sleep.{$today}.sleepTimeSeconds", 27000)
            ->assertJsonPath("kinds.hrv.{$today}.lastNightAvg", 68)
            ->assertJsonPath("kinds.stress.{$today}.values.overallStressLevel", 31)
            ->assertJsonPath("kinds.body_battery.{$today}.charged", 60)
            ->assertJsonPath("kinds.summary.{$today}.heartRate.restingHeartRate", 49)
            ->assertJsonMissingPath("kinds.sleep.{$today}.secret")
            ->assertJsonMissingPath("kinds.summary.{$today}.uuid");
    }

    public function test_second_sync_replaces_instead_of_duplicating(): void
    {
        $this->connect();
        $this->fakeGarmin();
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 1])->assertOk();
        $this->actingAs($user)->postJson('/api/garmin/sync', ['days' => 1])->assertOk();
        $this->assertSame(5, DB::table('garmin_days')->count());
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
    }
}
