<?php

namespace Tests\Feature\Domains\Sync;

use App\Models\User;
use App\Support\Sync\RecordMeta;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Symfony\Component\HttpFoundation\Response;
use Tests\TestCase;

final class SyncTest extends TestCase
{
    use RefreshDatabase;

    private const T = 1_765_000_000_000;

    /**
     * @param  array<string, mixed>  $over
     * @return array<string, mixed>
     */
    private function training(string $id = 'train-0001', int $updatedAt = self::T, array $over = []): array
    {
        return array_merge([
            'id' => $id,
            'updatedAt' => $updatedAt,
            'name' => 'Rustig',
            'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 600]],
        ], $over);
    }

    /**
     * @param  array<string, mixed>  $over
     * @return array<string, mixed>
     */
    private function runRecord(string $id = 'run-00001', array $over = []): array
    {
        return array_merge([
            'id' => $id,
            'updatedAt' => self::T,
            'startedAt' => self::T - 3_600_000,
            'elapsed' => 1800,
            'planned' => 1800,
            'completed' => true,
        ], $over);
    }

    /**
     * @param  TestResponse<Response>  $response
     * @return array<string, mixed>
     */
    private function recordAt(TestResponse $response, string $path): array
    {
        $record = $response->json($path);
        $this->assertIsArray($record);
        /** @var array<string, mixed> $record */

        return $record;
    }

    private function signIn(): void
    {
        $this->actingAs(User::factory()->create());
    }

    public function test_guest_gets_401_on_both_endpoints(): void
    {
        $this->getJson('/api/sync')->assertUnauthorized();
        $this->postJson('/api/sync', [])->assertUnauthorized();
    }

    public function test_empty_database_returns_empty_collections_and_no_store(): void
    {
        $this->signIn();

        $response = $this->getJson('/api/sync')->assertOk();
        $response->assertJson(['trainings' => [], 'history' => [], 'profile' => [], 'activities' => []]);
        $this->assertIsInt($response->json('serverTime'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
    }

    public function test_posted_records_come_back_in_the_client_shape_with_client_ids(): void
    {
        $this->signIn();

        $response = $this->postJson('/api/sync', [
            'trainings' => [$this->training(over: ['notes' => 'rustig', 'plannedDates' => ['2026-12-12']])],
            'history' => [$this->runRecord(over: ['trainingId' => 'train-0001', 'rpe' => 6])],
            'profile' => [['id' => 'whatever', 'updatedAt' => self::T, 'maxHr' => 190]],
        ])->assertOk();

        $training = $this->recordAt($response, 'trainings.0');
        $this->assertSame('train-0001', $training['id']);
        $this->assertSame('Rustig', $training['name']);
        $this->assertSame('rustig', $training['notes']);
        $this->assertSame(['2026-12-12'], $training['plannedDates']);
        $this->assertSame(self::T, $training['updatedAt']);
        $this->assertArrayNotHasKey('deleted', $training);
        $this->assertArrayNotHasKey('planId', $training);

        $run = $this->recordAt($response, 'history.0');
        $this->assertSame(self::T - 3_600_000, $run['startedAt']);
        $this->assertSame(6, $run['rpe']);
        $this->assertNull($run['note']);
        $this->assertSame('train-0001', $run['trainingId']);

        $this->assertSame('athlete', $response->json('profile.0.id'));
        $this->assertSame(190, $response->json('profile.0.maxHr'));
        $this->assertNull($response->json('profile.0.restHr'));

        $this->assertSame($response->json('trainings'), $this->getJson('/api/sync')->json('trainings'));
    }

    public function test_a_note_keeps_its_lines(): void
    {
        $this->signIn();

        $this->postJson('/api/sync', ['history' => [$this->runRecord(over: ['note' => "Regel een\r\nRegel twee"])]])
            ->assertOk()->assertJsonPath('history.0.note', "Regel een\nRegel twee");
    }

    public function test_a_body_that_cannot_be_read_is_refused_instead_of_seen_as_empty(): void
    {
        $this->signIn();
        $broken = str_replace('Kapot', 'Kapot \\ud83c', json_encode(['history' => [$this->runRecord(over: ['name' => 'Kapot'])]], JSON_THROW_ON_ERROR));

        foreach ([$broken, '{"history":['] as $body) {
            $this->call('POST', '/api/sync', server: ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'], content: $body)
                ->assertStatus(400)->assertJsonPath('error', 'invalid_json');
        }
        $this->assertSame(0, DB::table('history')->count());
    }

    public function test_deleted_trainings_do_not_use_up_the_limit(): void
    {
        $this->signIn();
        $ids = array_map(static fn (int $n): string => sprintf('train-%04d', $n), range(1, 500));
        $this->postJson('/api/sync', ['trainings' => array_map(fn (string $id): array => $this->training($id), $ids)])->assertOk();
        $this->postJson('/api/sync', ['trainings' => [$this->training('train-0501')]])->assertStatus(400);

        $this->postJson('/api/sync', ['trainings' => array_map(static fn (string $id): array => ['id' => $id, 'updatedAt' => self::T + 1, 'deleted' => true], $ids)])->assertOk();
        $this->postJson('/api/sync', ['trainings' => [$this->training('train-0501')]])->assertOk();
    }

    public function test_sport_survives_the_round_trip_and_is_left_out_when_absent_or_unknown(): void
    {
        $this->signIn();

        $response = $this->postJson('/api/sync', [
            'trainings' => [$this->training(over: ['sport' => 'walk'])],
            'history' => [
                $this->runRecord(over: ['sport' => 'swim']),
                $this->runRecord('run-00002'),
                $this->runRecord('run-00003', ['sport' => 'quidditch']),
            ],
        ])->assertOk();

        $this->assertSame('walk', $response->json('trainings.0.sport'));
        $byId = [];
        foreach ([0, 1, 2] as $index) {
            $record = $this->recordAt($response, "history.{$index}");
            $this->assertIsString($record['id']);
            $byId[$record['id']] = $record;
        }
        $this->assertSame('swim', $byId['run-00001']['sport'] ?? null);
        $this->assertArrayNotHasKey('sport', $byId['run-00002']);
        $this->assertArrayNotHasKey('sport', $byId['run-00003']);
    }

    public function test_ids_are_stored_as_uuid_v5_with_the_client_id_as_legacy_id(): void
    {
        $this->signIn();
        $this->postJson('/api/sync', ['trainings' => [$this->training()]])->assertOk();

        $row = DB::table('trainings')->first();
        $this->assertNotNull($row);
        $this->assertSame('train-0001', $row->legacy_id);
        $this->assertSame(RecordMeta::uuid('trainings', 'train-0001'), $row->id);
        $this->assertSame(RecordMeta::uuid('trainings', 'train-0001'), RecordMeta::uuid('trainings', 'train-0001'));
        $this->assertNotSame(RecordMeta::uuid('history', 'train-0001'), $row->id);
    }

    public function test_last_updated_at_wins(): void
    {
        $this->signIn();
        $this->postJson('/api/sync', ['trainings' => [$this->training(over: ['name' => 'Eerste'])]])->assertOk();

        $older = $this->postJson('/api/sync', ['trainings' => [$this->training(updatedAt: self::T - 1, over: ['name' => 'Ouder'])]]);
        $this->assertSame('Eerste', $older->json('trainings.0.name'));

        $same = $this->postJson('/api/sync', ['trainings' => [$this->training(over: ['name' => 'Gelijk'])]]);
        $this->assertSame('Eerste', $same->json('trainings.0.name'));

        $newer = $this->postJson('/api/sync', ['trainings' => [$this->training(updatedAt: self::T + 1, over: ['name' => 'Nieuwer'])]]);
        $this->assertSame('Nieuwer', $newer->json('trainings.0.name'));
        $this->assertSame(self::T + 1, $newer->json('trainings.0.updatedAt'));
    }

    public function test_deleting_is_a_tombstone_that_stays_in_the_snapshot(): void
    {
        $this->signIn();
        $this->postJson('/api/sync', ['trainings' => [$this->training()]])->assertOk();

        $response = $this->postJson('/api/sync', ['trainings' => [['id' => 'train-0001', 'updatedAt' => self::T + 5, 'deleted' => true]]])->assertOk();

        $record = $this->recordAt($response, 'trainings.0');
        $this->assertTrue($record['deleted']);
        $this->assertArrayNotHasKey('name', $record);
        $this->assertSame(1, DB::table('trainings')->count());
    }

    public function test_changed_at_is_server_time_and_strictly_increasing(): void
    {
        $this->signIn();
        $response = $this->postJson('/api/sync', ['trainings' => [
            $this->training('train-0001'),
            $this->training('train-0002'),
            $this->training('train-0003'),
        ]])->assertOk();

        $trainings = $response->json('trainings');
        $this->assertIsArray($trainings);
        $changed = array_map(static fn (mixed $value): int => is_numeric($value) ? (int) $value : 0, array_column($trainings, 'changedAt'));
        $this->assertCount(3, array_unique($changed, SORT_NUMERIC));
        $this->assertGreaterThan(self::T, min([PHP_INT_MAX, ...$changed]));

        $second = $this->postJson('/api/sync', ['history' => [$this->runRecord()]])->assertOk();
        $this->assertGreaterThan(max([0, ...$changed]), $second->json('history.0.changedAt'));
    }

    public function test_duplicate_ids_in_one_batch_keep_the_newest(): void
    {
        $this->signIn();

        $response = $this->postJson('/api/sync', ['trainings' => [
            $this->training(updatedAt: self::T, over: ['name' => 'Oud']),
            $this->training(updatedAt: self::T + 10, over: ['name' => 'Nieuw']),
        ]])->assertOk();

        $trainings = $response->json('trainings');
        $this->assertIsArray($trainings);
        $this->assertCount(1, $trainings);
        $this->assertSame('Nieuw', $response->json('trainings.0.name'));
    }

    public function test_an_invalid_record_rejects_the_whole_batch(): void
    {
        $this->signIn();

        $this->postJson('/api/sync', ['trainings' => [
            $this->training('train-0001'),
            $this->training('train-0002', over: ['items' => []]),
        ]])->assertStatus(400)->assertJson(['error' => 'invalid_request', 'message' => 'Een training heeft minstens één stap nodig']);

        $this->assertSame(0, DB::table('trainings')->count());
    }

    public function test_updated_at_more_than_a_day_ahead_is_rejected(): void
    {
        $this->signIn();

        $this->postJson('/api/sync', ['trainings' => [$this->training(updatedAt: RecordMeta::nowMs() + 2 * 86_400_000)]])
            ->assertStatus(400)->assertJson(['message' => 'Ongeldige updatedAt']);
    }

    public function test_numbers_the_database_cannot_store_are_refused_as_an_invalid_record(): void
    {
        $this->signIn();

        foreach (['startedAt' => 1.0e18, 'elapsed' => 1.0e30, 'distance' => 1.0e30] as $field => $value) {
            $this->postJson('/api/sync', ['history' => [$this->runRecord(over: [$field => $value])]])
                ->assertStatus(400)->assertJson(['error' => 'invalid_request']);
        }
    }

    public function test_bad_shape_is_a_422(): void
    {
        $this->signIn();

        $this->postJson('/api/sync', ['trainings' => 'nee'])->assertUnprocessable();
        $this->postJson('/api/sync', ['profile' => array_fill(0, 6, ['id' => 'athlete', 'updatedAt' => self::T])])->assertUnprocessable();
    }

    public function test_activities_cannot_be_written_by_clients_but_are_in_the_snapshot(): void
    {
        $this->signIn();

        $this->postJson('/api/sync', ['activities' => [['id' => 'strava-123', 'updatedAt' => self::T, 'startedAt' => self::T]]])->assertOk();
        $this->assertSame(0, DB::table('activities')->count());

        DB::table('activities')->insert([
            'id' => RecordMeta::uuid('activities', 'strava-123'), 'legacy_id' => 'strava-123',
            'updated_at' => now(), 'changed_at' => now(), 'deleted' => false,
            'source' => 'strava', 'name' => 'Loopje', 'sport' => 'Run', 'started_at' => now(), 'distance_m' => 5000,
        ]);

        $activity = $this->recordAt($this->getJson('/api/sync'), 'activities.0');
        $this->assertSame('strava-123', $activity['id']);
        $this->assertSame(5000, $activity['distance']);
        $this->assertNull($activity['laps']);
    }

    public function test_millisecond_precision_survives_the_round_trip(): void
    {
        $this->signIn();

        $response = $this->postJson('/api/sync', ['history' => [$this->runRecord(over: ['updatedAt' => self::T + 123, 'startedAt' => self::T + 7])]])->assertOk();

        $this->assertSame(self::T + 123, $response->json('history.0.updatedAt'));
        $this->assertSame(self::T + 7, $response->json('history.0.startedAt'));
    }

    public function test_strength_sets_are_stored_with_the_training_and_checked(): void
    {
        $this->actingAs(User::factory()->create());
        $sets = [['exercise' => 'Squat', 'reps' => 8, 'kg' => 42.5], ['exercise' => 'Opdrukken', 'reps' => 12, 'kg' => null]];
        $response = $this->postJson('/api/sync', ['history' => [$this->runRecord(over: ['sport' => 'strength', 'sets' => $sets])]])->assertOk();
        $this->assertEquals($sets, $this->recordAt($response, 'history.0')['sets'] ?? null);

        foreach ([['reps' => 0], ['kg' => -2], ['kg' => 'zwaar'], ['exercise' => ''], ['reps' => null]] as $wrong) {
            $this->postJson('/api/sync', ['history' => [$this->runRecord('run-00009', ['sets' => [array_merge($sets[0], $wrong)]])]])->assertStatus(400);
        }
        $plain = $this->postJson('/api/sync', ['history' => [$this->runRecord(over: ['updatedAt' => self::T + 5, 'sets' => null])]])->assertOk();
        $this->assertArrayNotHasKey('sets', $this->recordAt($plain, 'history.0'));
    }

    public function test_duo_role_survives_the_round_trip_and_is_left_out_when_unknown(): void
    {
        $this->signIn();
        $response = $this->postJson('/api/sync', ['history' => [$this->runRecord(over: ['duo' => 'steady'])]])->assertOk();
        $this->assertSame('steady', $this->recordAt($response, 'history.0')['duo'] ?? null);

        $unknown = $this->postJson('/api/sync', ['history' => [$this->runRecord(over: ['updatedAt' => self::T + 5, 'duo' => ['x']])]])->assertOk();
        $this->assertArrayNotHasKey('duo', $this->recordAt($unknown, 'history.0'));
    }

    public function test_year_goal_is_stored_with_the_profile_and_checked(): void
    {
        $this->actingAs(User::factory()->create());
        $journey = ['route' => 'h2163573', 'sports' => ['run', 'walk', 'swim', ['x']], 'start' => '2026-01-01'];

        $response = $this->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => self::T, 'journey' => $journey]]])->assertOk();
        $this->assertEquals(['route' => 'h2163573', 'sports' => ['walk', 'run'], 'start' => '2026-01-01'], $this->recordAt($response, 'profile.0')['journey'] ?? null);

        foreach ([['route' => 'x/../y'], ['sports' => ['swim']], ['start' => '2026-02-31']] as $wrong) {
            $this->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => self::T + 1, 'journey' => array_merge($journey, $wrong)]]])->assertStatus(400);
        }

        $cleared = $this->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => self::T + 2, 'journey' => null]]])->assertOk();
        $this->assertArrayNotHasKey('journey', $this->recordAt($cleared, 'profile.0'));
    }

    public function test_the_runners_of_the_schema_are_stored_with_the_profile_and_checked(): void
    {
        $this->actingAs(User::factory()->create());
        $runners = ['fast' => 'Loper', 'steady' => 'Partner', 'steadyTime' => 1950];
        $record = ['id' => 'athlete', 'updatedAt' => self::T, 'runners' => $runners];
        $this->assertEquals($runners, $this->recordAt($this->postJson('/api/sync', ['profile' => [$record]])->assertOk(), 'profile.0')['runners'] ?? null);

        foreach (['x', ['fast' => 'Loper'], ['steadyTime' => 60] + $runners, ['steadyTime' => 'snel'] + $runners] as $wrong) {
            $this->postJson('/api/sync', ['profile' => [['updatedAt' => self::T + 1, 'runners' => $wrong] + $record]])->assertStatus(400);
        }

        $cleared = $this->recordAt($this->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => self::T + 2, 'runners' => null]]])->assertOk(), 'profile.0');
        $this->assertArrayNotHasKey('runners', $cleared);
    }

    public function test_goals_and_heart_rate_zones_are_stored_with_the_profile_and_checked(): void
    {
        $this->actingAs(User::factory()->create());
        $goal = ['period' => 'week', 'sport' => 'run', 'measure' => 'km', 'target' => 20];
        $record = ['id' => 'athlete', 'updatedAt' => self::T, 'goals' => [$goal, ['period' => 'year', 'sport' => null, 'measure' => 'count', 'target' => 150]], 'hrZones' => [130, 145, 160, 175]];

        $stored = $this->recordAt($this->postJson('/api/sync', ['profile' => [$record]])->assertOk(), 'profile.0');
        $this->assertEquals($record['goals'], $stored['goals'] ?? null);
        $this->assertSame($record['hrZones'], $stored['hrZones'] ?? null);

        $wrong = [
            ['goals' => 'x'], ['goals' => [['period' => 'day'] + $goal]], ['goals' => [['sport' => 'chess'] + $goal]], ['goals' => [['target' => 0] + $goal]], ['goals' => array_fill(0, 13, $goal)],
            ['hrZones' => [130, 145, 160]], ['hrZones' => [130, 145, 145, 175]], ['hrZones' => [130, 145, 160, 400]], ['hrZones' => 'x'],
        ];
        foreach ($wrong as $fields) {
            $this->postJson('/api/sync', ['profile' => [['updatedAt' => self::T + 1] + $fields + $record]])->assertStatus(400);
        }

        $cleared = $this->recordAt($this->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => self::T + 2, 'goals' => [], 'hrZones' => null]]])->assertOk(), 'profile.0');
        $this->assertArrayNotHasKey('goals', $cleared);
        $this->assertArrayNotHasKey('hrZones', $cleared);
    }
}
