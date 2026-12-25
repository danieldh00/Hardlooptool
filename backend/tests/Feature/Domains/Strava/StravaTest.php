<?php

namespace Tests\Feature\Domains\Strava;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Integrations\IntegrationStore;
use App\Domains\Strava\StravaClient;
use App\Domains\Strava\StravaConfig;
use App\Domains\Strava\StravaSync;
use App\Domains\Strava\SyncStravaJob;
use App\Models\User;
use Illuminate\Cache\ArrayStore;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

final class StravaTest extends TestCase
{
    use RefreshDatabase;

    private function connect(): void
    {
        app(StravaConfig::class)->save('12345', str_repeat('ab', 20));
        app(IntegrationStore::class)->put('strava', [
            'accessToken' => 'access', 'refreshToken' => 'refresh', 'expiresAt' => (time() + 3600) * 1000,
            'athlete' => ['id' => 99, 'name' => 'Test Loper'], 'lastSync' => 0, 'shoes' => [],
        ]);
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/strava/status')->assertUnauthorized();
        $this->postJson('/api/strava/sync')->assertUnauthorized();
        $this->getJson('/api/activities/strava-123456/detail')->assertUnauthorized();
    }

    public function test_status_never_exposes_tokens_or_secret(): void
    {
        $this->connect();
        $json = $this->actingAs(User::factory()->create())->getJson('/api/strava/status')->assertOk()
            ->assertJsonPath('connected', true)->assertJsonPath('athlete', 'Test Loper')->assertJsonPath('clientId', '12345')
            ->json();
        $this->assertStringNotContainsString('refresh', json_encode($json, JSON_THROW_ON_ERROR));
        $this->assertStringNotContainsString(str_repeat('ab', 20), json_encode($json, JSON_THROW_ON_ERROR));
    }

    public function test_config_is_validated_and_stored_encrypted(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/strava/config', ['clientId' => 'abc', 'clientSecret' => 'x'])->assertUnprocessable();
        $this->actingAs($user)->postJson('/api/strava/config', ['clientId' => '12345', 'clientSecret' => str_repeat('cd', 20)])->assertOk();
        $raw = DB::table('integrations')->where('provider', 'strava-config')->value('payload');
        $this->assertIsString($raw);
        $this->assertStringNotContainsString(str_repeat('cd', 20), $raw);
        $this->assertSame(str_repeat('cd', 20), app(StravaConfig::class)->credentials()['clientSecret'] ?? null);
    }

    public function test_sync_imports_every_sport_and_keeps_them_in_the_snapshot(): void
    {
        $this->connect();
        Http::fake([
            'www.strava.com/api/v3/athlete/activities*' => Http::sequence()->push([
                ['id' => 111, 'name' => 'Ochtendloop', 'sport_type' => 'Run', 'start_date' => '2026-12-01T07:00:00Z', 'distance' => 5000.4, 'moving_time' => 1500, 'elapsed_time' => 1550, 'total_elevation_gain' => 12.2, 'average_heartrate' => 150.4],
                ['id' => 222, 'name' => 'Fietsen', 'sport_type' => 'Ride', 'start_date' => '2026-12-01T09:00:00Z', 'distance' => 20000],
            ])->whenEmpty(Http::response([])),
            'www.strava.com/api/v3/athlete' => Http::response(['shoes' => [['id' => 'g1', 'name' => 'Nikes', 'distance' => 123456.7, 'primary' => true]]]),
            'www.strava.com/api/v3/activities/222*' => Http::response(null, 404),
            'www.strava.com/api/v3/activities/111/streams*' => Http::response(['time' => ['data' => [0, 100, 200]], 'distance' => ['data' => [0, 400, 800]]]),
            'www.strava.com/api/v3/activities/111' => Http::response(['laps' => []]),
        ]);

        $this->actingAs(User::factory()->create())->postJson('/api/strava/sync')->assertOk()
            ->assertJsonPath('imported', 2)->assertJsonPath('shoes.0.name', 'Nikes');

        $activities = $this->getJson('/api/sync')->assertOk()->json('activities');
        $this->assertIsArray($activities);
        $this->assertCount(2, $activities);
        $first = array_column($activities, null, 'id')['strava-111'] ?? null;
        $this->assertIsArray($first);
        $this->assertSame('strava-111', $first['id'] ?? null);
        $this->assertSame('ok', $first['detail'] ?? null);
        $efforts = $first['bestEfforts'] ?? null;
        $this->assertIsArray($efforts);
        $this->assertSame(100, $efforts[400] ?? null);
    }

    public function test_webhook_requires_the_secret_token_and_only_schedules_a_sync(): void
    {
        $this->connect();
        Queue::fake();
        $token = app(StravaConfig::class)->webhookToken();
        app(IntegrationStore::class)->put('strava-webhook', ['id' => 7, 'callback' => 'https://example.test/x']);

        $this->postJson('/api/strava/webhook/'.str_repeat('a', 32), [])->assertNotFound();
        $this->postJson('/api/strava/webhook/'.$token, ['subscription_id' => 8, 'owner_id' => 99, 'object_type' => 'activity', 'object_id' => 5, 'aspect_type' => 'create'])->assertOk();
        Queue::assertNothingPushed();
        $this->postJson('/api/strava/webhook/'.$token, ['subscription_id' => 7, 'owner_id' => 99, 'object_type' => 'activity', 'object_id' => 5, 'aspect_type' => 'create'])->assertOk();
        Queue::assertPushed(SyncStravaJob::class);
    }

    public function test_webhook_handshake(): void
    {
        $token = app(StravaConfig::class)->webhookToken();
        $this->getJson('/api/strava/webhook/'.$token.'?hub.mode=subscribe&hub.verify_token='.$token.'&hub.challenge=abc')
            ->assertOk()->assertExactJson(['hub.challenge' => 'abc']);
        $this->getJson('/api/strava/webhook/'.$token.'?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=abc')->assertForbidden();
    }

    public function test_unknown_detail_is_404(): void
    {
        $this->actingAs(User::factory()->create())->getJson('/api/activities/strava-999999/detail')->assertNotFound();
    }

    /**
     * @return list<array{id: int, sport_type: string, start_date: string, distance: int, average_cadence?: float}>
     */
    private function history(): array
    {
        $out = [];
        foreach (['2026-12-20', '2025-06-01', '2023-03-01', '2019-03-02', '2019-03-01'] as $index => $day) {
            $out[] = ['id' => 1000 + $index, 'sport_type' => $index === 3 ? 'Ride' : 'Run', 'start_date' => $day.'T08:00:00Z', 'distance' => 5000] + ($index === 4 ? ['average_cadence' => 81.2] : []);
        }

        return $out;
    }

    /**
     * Strava with short pages of two activities, newest first, like the real API may do.
     *
     * @param  array<string, string>  $headers
     */
    private function fakeHistory(array $headers = []): void
    {
        Http::fake(function (Request $request) use ($headers) {
            if (! str_contains($request->url(), '/athlete/activities')) {
                return Http::response(null, 404, $headers);
            }
            $query = $request->data();
            $after = is_numeric($query['after'] ?? null) ? (int) $query['after'] : null;
            $before = is_numeric($query['before'] ?? null) ? (int) $query['before'] : PHP_INT_MAX;
            $hits = array_values(array_filter($this->history(), static function (array $a) use ($after, $before): bool {
                $start = (int) strtotime($a['start_date']);

                return $start < $before && ($after === null || $start > $after);
            }));
            $page = is_numeric($query['page'] ?? null) ? (int) $query['page'] : 1;

            return Http::response(array_slice($hits, ($page - 1) * 2, 2), 200, $headers);
        });
    }

    /**
     * @return list<string>
     */
    private function storedIds(): array
    {
        $ids = [];
        foreach (DB::table('activities')->orderBy('legacy_id')->pluck('legacy_id') as $id) {
            $ids[] = is_string($id) ? $id : '';
        }

        return $ids;
    }

    public function test_background_sync_fetches_the_whole_history_of_every_sport_once(): void
    {
        $this->travelTo('2026-12-24T12:00:00Z');
        $this->connect();
        $this->fakeHistory();
        $sync = app(StravaSync::class);

        $this->assertSame(5, $sync->sync(background: true)['imported']);
        $this->assertSame(['strava-1000', 'strava-1001', 'strava-1002', 'strava-1003', 'strava-1004'], $this->storedIds());
        $this->assertSame('Ride', DB::table('activities')->where('legacy_id', 'strava-1003')->value('sport'));
        $this->assertTrue(app(IntegrationStore::class)->get('strava')['backfillDone'] ?? null);
        $this->assertFalse($sync->pending());

        $sync->sync(background: true);
        $this->assertCount(5, $this->storedIds());
    }

    public function test_backfill_continues_at_the_cursor_after_the_strava_limit(): void
    {
        $this->travelTo('2026-12-24T12:00:00Z');
        $this->connect();
        $calls = 0;
        Http::fake(function (Request $request) use (&$calls) {
            if (! str_contains($request->url(), 'before=')) {
                return Http::response(str_contains($request->url(), '/athlete/activities') ? [] : null, str_contains($request->url(), '/athlete/activities') ? 200 : 404);
            }

            return ++$calls === 1 ? Http::response(array_slice($this->history(), 1, 2)) : Http::response(null, 429);
        });
        app(StravaSync::class)->sync(background: true);
        $this->assertSame(['strava-1001', 'strava-1002'], $this->storedIds());
        $this->assertTrue(app(StravaSync::class)->pending());

        Http::swap(new Factory);
        $this->fakeHistory();
        app(StravaSync::class)->sync(background: true);
        Http::assertNotSent(static fn (Request $request): bool => str_contains($request->url(), 'before='.((int) strtotime('2026-11-24T12:00:00Z') + 1)));
        $this->assertCount(5, $this->storedIds());
    }

    public function test_history_is_read_again_for_the_average_cadence(): void
    {
        $this->travelTo('2026-12-24T12:00:00Z');
        $this->connect();
        $tokens = app(IntegrationStore::class)->get('strava') ?? [];
        app(IntegrationStore::class)->put('strava', [...$tokens, 'backfillBefore' => 1, 'backfillDone' => true]);
        $this->assertTrue(app(StravaSync::class)->pending());
        $this->fakeHistory();
        app(StravaSync::class)->sync(background: true);

        $this->assertSame(81, DB::table('activities')->where('legacy_id', 'strava-1004')->value('avg_cadence'));
        $activities = $this->actingAs(User::factory()->create())->getJson('/api/sync')->json('activities');
        $this->assertIsArray($activities);
        $byId = array_column($activities, null, 'id');
        $measured = $byId['strava-1004'] ?? null;
        $this->assertIsArray($measured);
        $this->assertSame(81, $measured['avgCadence'] ?? null);
        $this->assertArrayNotHasKey('avgCadence', (array) ($byId['strava-1000'] ?? []));
        $this->assertFalse(app(StravaSync::class)->pending());
    }

    /**
     * @param  list<array{id: int, callback_url: string}>  $existing
     * @return TestResponse<Response>
     */
    private function enableWebhook(array $existing): TestResponse
    {
        config(['app.url' => 'https://app.example.test']);
        $this->connect();
        Http::fake(static fn (Request $request) => match ($request->method()) {
            'GET' => Http::response($existing),
            'DELETE' => Http::response(null, 204),
            default => Http::response(['id' => 77], 201),
        });

        return $this->actingAs(User::factory()->create())->postJson('/api/strava/webhook/enable');
    }

    public function test_webhook_replaces_the_subscription_of_an_earlier_version_of_the_app(): void
    {
        $this->enableWebhook([['id' => 5, 'callback_url' => 'https://app.example.test/api/strava/webhook/old']])->assertOk();
        Http::assertSent(static fn (Request $request): bool => $request->method() === 'DELETE' && str_contains($request->url(), '/push_subscriptions/5'));
        $this->assertSame(77, app(IntegrationStore::class)->get('strava-webhook')['id'] ?? null);
    }

    public function test_webhook_reuses_its_own_subscription(): void
    {
        $callback = 'https://app.example.test/api/strava/webhook/'.app(StravaConfig::class)->webhookToken();
        $this->enableWebhook([['id' => 5, 'callback_url' => $callback]])->assertOk();
        Http::assertNotSent(static fn (Request $request): bool => $request->method() !== 'GET');
        $this->assertSame(5, app(IntegrationStore::class)->get('strava-webhook')['id'] ?? null);
    }

    public function test_webhook_leaves_the_subscription_of_another_app_alone(): void
    {
        $this->enableWebhook([['id' => 5, 'callback_url' => 'https://other.example.test/hook']])->assertStatus(409)->assertJsonPath('error', 'subscription_taken');
        Http::assertNotSent(static fn (Request $request): bool => $request->method() !== 'GET');
    }

    public function test_refused_webhook_says_why(): void
    {
        config(['app.url' => 'https://app.example.test']);
        $this->connect();
        Http::fake(static fn (Request $request) => $request->method() === 'GET'
            ? Http::response([])
            : Http::response(['errors' => [['field' => 'callback url', 'code' => 'not verifiable']]], 400));
        $this->actingAs(User::factory()->create())->postJson('/api/strava/webhook/enable')->assertStatus(424)
            ->assertJsonPath('message', 'Strava weigerde automatisch bijwerken (400, callback url: not verifiable).');
    }

    public function test_sync_from_the_screen_leaves_the_history_to_the_background(): void
    {
        $this->travelTo('2026-12-24T12:00:00Z');
        $this->connect();
        $this->fakeHistory();
        $this->actingAs(User::factory()->create())->postJson('/api/strava/sync')->assertOk()->assertJsonPath('imported', 1);
        $this->assertTrue(app(StravaSync::class)->pending());
    }

    /**
     * @param  array<string, mixed>|null  $streams  null = Strava answers 500
     */
    private function fakeRun(?array $streams, ?string $description = null): void
    {
        Http::fake([
            'www.strava.com/api/v3/athlete/activities*' => Http::response([
                ['id' => 111, 'name' => 'Ochtendloop', 'sport_type' => 'Run', 'start_date' => '2026-12-01T07:00:00Z', 'distance' => 800, 'moving_time' => 200, 'elapsed_time' => 200],
            ]),
            'www.strava.com/api/v3/athlete' => Http::response(['shoes' => []]),
            'www.strava.com/api/v3/activities/111/streams*' => $streams === null ? Http::response([], 500) : Http::response($streams),
            'www.strava.com/api/v3/activities/111' => Http::response(['laps' => [], 'description' => $description, 'calories' => 63.4]),
        ]);
    }

    public function test_detail_has_the_gps_track_and_description(): void
    {
        $this->connect();
        $this->fakeRun([
            'time' => ['data' => [0, 100, 200]],
            'distance' => ['data' => [0, 400, 800]],
            'latlng' => ['data' => [null, [52.4123456, 5.8123456], [52.413, 5.813]]],
        ], "Rustig rondje\nMet wind mee");
        $this->actingAs(User::factory()->create())->postJson('/api/strava/sync')->assertOk();

        $this->getJson('/api/activities/strava-111/detail')->assertOk()
            ->assertJsonPath('streams.ll', [[52.41235, 5.81235], [52.41235, 5.81235], [52.413, 5.813]])
            ->assertJsonPath('activity.description', "Rustig rondje\nMet wind mee");

        // A later sync gets no description in the list and must keep the stored one.
        $this->postJson('/api/strava/sync')->assertOk();
        $this->getJson('/api/activities/strava-111/detail')->assertOk()->assertJsonPath('activity.description', "Rustig rondje\nMet wind mee");
    }

    public function test_calories_come_from_the_details_and_survive_the_next_sync(): void
    {
        $this->connect();
        $this->fakeRun(['time' => ['data' => [0, 200]], 'distance' => ['data' => [0, 800]]]);
        $this->actingAs(User::factory()->create())->postJson('/api/strava/sync')->assertOk();
        $this->postJson('/api/strava/sync')->assertOk();

        $this->getJson('/api/activities/strava-111/detail')->assertOk()->assertJsonPath('activity.calories', 63);
    }

    public function test_background_sync_adds_calories_to_activities_stored_without_them(): void
    {
        $this->travelTo('2026-12-24T12:00:00Z');
        $this->connect();
        $this->fakeRun(null);
        app(ActivityWriter::class)->write([
            ['id' => 'strava-111', 'updatedAt' => 1, 'name' => 'Loop', 'startedAt' => 1764572400000, 'distance' => 800, 'detail' => 'ok', 'laps' => [['start' => 0, 'end' => 200, 'distance' => 800]]],
        ]);

        app(StravaSync::class)->sync(background: true);

        $row = DB::table('activities')->where('legacy_id', 'strava-111')->first(['calories', 'detail', 'laps']);
        $this->assertSame(63, $row?->calories);
        $this->assertSame('ok', $row->detail);
        $this->assertNotNull($row->laps);
    }

    public function test_streams_stored_without_gps_are_fetched_once_more_on_open(): void
    {
        $this->connect();
        $this->fakeRun(['time' => ['data' => [0, 100, 200]], 'distance' => ['data' => [0, 400, 800]]]);
        $this->actingAs(User::factory()->create())->postJson('/api/strava/sync')->assertOk();
        app(ActivityWriter::class)->putStream('strava-111', ['t' => [0, 100], 'd' => [0, 400]]);
        $before = count(Http::recorded());

        $this->getJson('/api/activities/strava-111/detail')->assertOk()->assertJsonPath('streams.ll', null)->assertJsonPath('streams.t', [0, 100, 200]);
        $this->assertCount($before + 2, Http::recorded());
        $this->getJson('/api/activities/strava-111/detail')->assertOk();
        $this->assertCount($before + 2, Http::recorded());
    }

    public function test_stored_streams_stay_available_when_the_gps_fetch_fails(): void
    {
        $this->connect();
        $this->fakeRun(null);
        app(ActivityWriter::class)->write([['id' => 'strava-111', 'updatedAt' => 1, 'name' => 'Loop', 'startedAt' => 1764572400000, 'distance' => 400, 'detail' => 'ok']]);
        app(ActivityWriter::class)->putStream('strava-111', ['t' => [0, 100], 'd' => [0, 400]]);

        $this->actingAs(User::factory()->create())->getJson('/api/activities/strava-111/detail')->assertOk()->assertJsonPath('streams.t', [0, 100]);
    }

    /** @param array<string, mixed> $answer */
    private function revokedMessage(array $answer, int $status): void
    {
        $this->connect();
        $store = app(IntegrationStore::class);
        $store->put('strava', ['expiresAt' => 0] + (array) $store->get('strava'));
        $store->put('strava-webhook', ['id' => 7, 'callback' => 'https://app.example.test/x']);
        Http::fake(['www.strava.com/oauth/token' => Http::response($answer, $status)]);
        $this->postJson('/api/strava/webhook/'.app(StravaConfig::class)->webhookToken(), ['subscription_id' => 7, 'owner_id' => 99, 'object_type' => 'athlete', 'object_id' => 99, 'aspect_type' => 'update', 'updates' => ['authorized' => 'false']]);
    }

    public function test_access_revoked_at_strava_forgets_the_connection(): void
    {
        $this->revokedMessage(['errors' => [['resource' => 'RefreshToken', 'field' => 'refresh_token', 'code' => 'invalid']]], 400);

        $this->assertNull(app(IntegrationStore::class)->get('strava'));
    }

    public function test_a_failure_at_strava_never_forgets_the_connection(): void
    {
        $this->revokedMessage([], 503);
        $this->assertNotNull(app(IntegrationStore::class)->get('strava'));
    }

    public function test_a_refused_client_secret_never_forgets_the_connection(): void
    {
        $this->revokedMessage(['errors' => [['resource' => 'Application', 'field' => 'client_secret', 'code' => 'invalid']]], 401);
        $this->assertNotNull(app(IntegrationStore::class)->get('strava'));
    }

    public function test_a_refresh_by_another_process_is_reused(): void
    {
        $this->connect();
        $store = app(IntegrationStore::class);
        $fresh = (array) $store->get('strava');
        $store->put('strava', ['expiresAt' => 0] + $fresh);
        Http::fake();
        // Somebody else refreshes between the first look and the lock.
        Cache::shouldReceive('lock')->once()->with('strava-tokens', 30)->andReturnUsing(static function () use ($store, $fresh): Lock {
            $store->put('strava', ['accessToken' => 'newer'] + $fresh);

            return (new ArrayStore)->lock('strava-tokens', 30);
        });

        $this->assertSame('newer', app(StravaClient::class)->freshTokens()['accessToken'] ?? null);
        Http::assertNothingSent();
    }
}
