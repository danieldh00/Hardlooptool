<?php

namespace Tests\Feature\Domains\Calendar;

use App\Domains\Calendar\CalendarConfig;
use App\Domains\Calendar\CalendarSettings;
use App\Domains\Calendar\SyncCalendarJob;
use App\Domains\Integrations\IntegrationStore;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Tests\TestCase;

final class CalendarTest extends TestCase
{
    use RefreshDatabase;

    private const SETTINGS = ['tenantId' => 'contoso.example', 'clientId' => '11111111-2222-3333-4444-555555555555', 'clientSecret' => 'geheim', 'mailbox' => 'agenda@example.test'];

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/agenda/status')->assertUnauthorized();
        $this->postJson('/api/agenda/sync')->assertUnauthorized();
        $this->postJson('/api/agenda/config', self::SETTINGS)->assertUnauthorized();
    }

    public function test_config_is_validated_tested_and_stored_encrypted(): void
    {
        Cache::flush();
        Http::fake([
            'login.microsoftonline.com/*' => Http::response(['access_token' => 'tok', 'expires_in' => 3600]),
            'graph.microsoft.com/*' => Http::response(['name' => 'Agenda']),
        ]);
        $user = User::factory()->create();

        $this->actingAs($user)->postJson('/api/agenda/config', [...self::SETTINGS, 'mailbox' => 'geen-adres'])->assertUnprocessable();
        $this->actingAs($user)->postJson('/api/agenda/config', self::SETTINGS)->assertOk()->assertJsonPath('calendar', 'Agenda');

        $raw = DB::table('integrations')->where('provider', 'graph-config')->value('payload');
        $this->assertIsString($raw);
        $this->assertStringNotContainsString('geheim', $raw);
        $this->actingAs($user)->getJson('/api/agenda/status')->assertOk()
            ->assertJsonPath('configured', true)->assertJsonPath('mailbox', 'agenda@example.test')
            ->assertJsonMissingPath('clientSecret');
    }

    public function test_sync_creates_events_for_planned_days(): void
    {
        Cache::flush();
        app(CalendarConfig::class)->save(new CalendarSettings('contoso.example', '11111111-2222-3333-4444-555555555555', 'geheim', 'agenda@example.test'));
        $day = now('Europe/Amsterdam')->addDays(3)->format('Y-m-d');
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/sync', ['trainings' => [[
            'id' => 'training-1', 'updatedAt' => (int) (microtime(true) * 1000), 'name' => 'Duurloop',
            'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 1800]], 'plannedDates' => [$day],
        ]]])->assertOk();
        $created = false;
        Http::fake([
            'login.microsoftonline.com/*' => Http::response(['access_token' => 'tok', 'expires_in' => 3600]),
            // Behaves like a calendar: after the POST the event is listed.
            'graph.microsoft.com/*' => static function (Request $request) use (&$created, $day) {
                if ($request->method() === 'POST') {
                    $created = true;

                    return Http::response(['id' => 'event-1'], 201);
                }

                return Http::response(['value' => $created ? [['id' => 'event-1', 'subject' => '🏃 Hardlopen: Duurloop', 'isCancelled' => false, 'start' => ['dateTime' => $day.'T00:00:00.0000000']]] : []]);
            },
        ]);

        $this->actingAs($user)->postJson('/api/agenda/sync')->assertOk()->assertJsonPath('created', 1);
        $this->actingAs($user)->postJson('/api/agenda/sync')->assertOk()->assertJsonPath('created', 0)->assertJsonPath('updated', 0);
        $this->actingAs($user)->getJson('/api/agenda/status')->assertJsonPath('events', 1);
    }

    public function test_sync_adopts_existing_events_and_removes_extra_copies(): void
    {
        Cache::flush();
        app(CalendarConfig::class)->save(new CalendarSettings('contoso.example', '11111111-2222-3333-4444-555555555555', 'geheim', 'agenda@example.test'));
        $day = now('Europe/Amsterdam')->addDays(3)->format('Y-m-d');
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/sync', ['trainings' => [[
            'id' => 'training-1', 'updatedAt' => (int) (microtime(true) * 1000), 'name' => 'Duurloop',
            'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 1800]], 'plannedDates' => [$day],
        ]]])->assertOk();
        $existing = static fn (string $id, string $icon): array => ['id' => $id, 'subject' => $icon.' Hardlopen: Duurloop', 'isCancelled' => false, 'start' => ['dateTime' => $day.'T00:00:00.0000000']];
        Http::fake([
            'login.microsoftonline.com/*' => Http::response(['access_token' => 'tok', 'expires_in' => 3600]),
            'graph.microsoft.com/*' => static fn (Request $request) => $request->method() === 'GET'
                ? Http::response(['value' => [$existing('a', '🏃'), $existing('b', '🏃'), $existing('c', '✅')]])
                : Http::response(['id' => 'nieuw'], $request->method() === 'DELETE' ? 204 : 200),
        ]);

        $this->actingAs($user)->postJson('/api/agenda/sync')->assertOk()
            ->assertJsonPath('created', 0)->assertJsonPath('updated', 1)->assertJsonPath('deleted', 2);
        Http::assertSent(static fn (Request $request): bool => $request->method() === 'DELETE' && str_ends_with($request->url(), '/events/b'));
        Http::assertSent(static fn (Request $request): bool => $request->method() === 'DELETE' && str_ends_with($request->url(), '/events/c'));
        Http::assertNotSent(static fn (Request $request): bool => $request->method() === 'POST' && str_contains($request->url(), '/events'));
        $this->actingAs($user)->getJson('/api/agenda/status')->assertJsonPath('events', 1);
    }

    /** The regression of PR 93: linking the calendar again must not create every appointment a second time. */
    public function test_linking_again_with_a_lost_mapping_does_not_create_duplicates(): void
    {
        Cache::flush();
        $day = now('Europe/Amsterdam')->addDays(3)->format('Y-m-d');
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/sync', ['trainings' => [[
            'id' => 'training-1', 'updatedAt' => (int) (microtime(true) * 1000), 'name' => 'Duurloop',
            'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 1800]], 'plannedDates' => [$day],
        ]]])->assertOk();

        // A calendar that keeps its events between the runs, like the real one.
        $events = [];
        $posts = 0;
        Http::fake([
            'login.microsoftonline.com/*' => Http::response(['access_token' => 'tok', 'expires_in' => 3600]),
            'graph.microsoft.com/*' => static function (Request $request) use (&$events, &$posts, $day) {
                if ($request->method() === 'POST' && str_contains($request->url(), '/events')) {
                    $posts++;
                    $id = 'event-'.$posts;
                    $events[$id] = ['id' => $id, 'subject' => '🏃 Hardlopen: Duurloop', 'isCancelled' => false, 'start' => ['dateTime' => $day.'T00:00:00.0000000']];

                    return Http::response(['id' => $id], 201);
                }
                if ($request->method() === 'DELETE') {
                    unset($events[basename($request->url())]);

                    return Http::response('', 204);
                }

                return Http::response(['name' => 'Agenda', 'value' => array_values($events)]);
            },
        ]);

        // Saving the config may sync by itself (queue), so count the appointments instead of the sync result.
        $this->actingAs($user)->postJson('/api/agenda/config', self::SETTINGS)->assertOk();
        $this->actingAs($user)->postJson('/api/agenda/sync')->assertOk();
        $this->assertCount(1, $events);
        $this->assertSame(1, $posts);

        // Linking again (new app registration, restored backup, ...) loses the mapping, but the appointments remain.
        DB::table('integrations')->where('provider', 'graph')->delete();
        $this->actingAs($user)->postJson('/api/agenda/config', self::SETTINGS)->assertOk();
        $this->actingAs($user)->postJson('/api/agenda/sync')->assertOk()->assertJsonPath('created', 0);
        $this->actingAs($user)->postJson('/api/agenda/sync')->assertOk()->assertJsonPath('created', 0);

        $this->assertSame(1, $posts, 'Linking again created the appointment a second time');
        $this->assertCount(1, $events);
    }

    public function test_a_round_that_is_already_running_gives_a_clear_answer(): void
    {
        Sleep::fake(syncWithCarbon: true);
        app(CalendarConfig::class)->save(new CalendarSettings('contoso.example', '11111111-2222-3333-4444-555555555555', 'geheim', 'agenda@example.test'));
        $lock = Cache::lock('calendar-sync', 300);
        $this->assertTrue($lock->get());
        $user = User::factory()->create();

        $this->actingAs($user)->postJson('/api/agenda/sync')->assertStatus(409)->assertJsonPath('error', 'busy');
        $this->actingAs($user)->postJson('/api/agenda/disconnect')->assertStatus(409);
        $this->actingAs($user)->getJson('/api/agenda/status')->assertJsonPath('configured', true);
        $lock->release();
    }

    public function test_disconnect_reports_the_events_that_stay_behind(): void
    {
        Cache::flush();
        app(CalendarConfig::class)->save(new CalendarSettings('contoso.example', '11111111-2222-3333-4444-555555555555', 'geheim', 'agenda@example.test'));
        $day = now('Europe/Amsterdam')->addDays(3)->format('Y-m-d');
        app(IntegrationStore::class)->put('graph', ['events' => [
            'training-1|'.$day => ['id' => 'weg', 'hash' => 'x', 'day' => $day],
            'training-2|'.$day => ['id' => 'blijft', 'hash' => 'x', 'day' => $day],
        ]]);
        Http::fake([
            'login.microsoftonline.com/*' => Http::response(['access_token' => 'tok', 'expires_in' => 3600]),
            '*/events/weg' => Http::response(null, 204),
            '*/events/blijft' => Http::response(null, 429),
        ]);
        $user = User::factory()->create();

        $this->actingAs($user)->postJson('/api/agenda/disconnect')->assertOk()->assertJsonPath('left', 1);
        $this->actingAs($user)->getJson('/api/agenda/status')->assertJsonPath('configured', false);
    }

    public function test_a_change_during_a_round_gets_a_round_of_its_own(): void
    {
        Cache::flush();
        config(['queue.default' => 'database']);
        app(CalendarConfig::class)->save(new CalendarSettings('contoso.example', '11111111-2222-3333-4444-555555555555', 'geheim', 'agenda@example.test'));
        SyncCalendarJob::dispatch();
        SyncCalendarJob::dispatch();
        $this->assertDatabaseCount('jobs', 1);
        $calls = 0;
        Http::fake([
            'login.microsoftonline.com/*' => Http::response(['access_token' => 'tok', 'expires_in' => 3600]),
            // While the round reads the calendar, another change comes in.
            'graph.microsoft.com/*' => static function () use (&$calls) {
                $calls++;
                SyncCalendarJob::dispatch();

                return Http::response(['value' => []]);
            },
        ]);

        $this->artisan('queue:work', ['--once' => true]);

        $this->assertGreaterThan(0, $calls);
        $this->assertDatabaseCount('jobs', 1);
    }

    public function test_week_rejects_a_bad_date(): void
    {
        $this->actingAs(User::factory()->create())->getJson('/api/agenda/week?start=morgen')->assertUnprocessable();
    }
}
