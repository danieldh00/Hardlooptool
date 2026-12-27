<?php

namespace Tests\Feature\Domains\People;

use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

final class PersonWorkoutsTest extends TestCase
{
    use RefreshDatabase;

    private const START = '2026-12-28T19:00:00+01:00';

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(CarbonImmutable::parse('2026-12-28T12:00:00+01:00'));
    }

    private function connect(User $user): string
    {
        $token = $this->actingAs($user)->postJson('/api/people/feed')->assertOk()->assertJsonPath('active', true)->json('token');
        $this->assertIsString($token);
        $this->travelTo(CarbonImmutable::parse('2026-12-28T21:00:00+01:00'));

        return $token;
    }

    /**
     * What the phone sends about a workout with a heart rate every five seconds.
     *
     * @return array<string, string>
     */
    private function samples(string $start = self::START, int $minutes = 30): array
    {
        $first = CarbonImmutable::parse($start);
        $times = array_map(static fn (int $second): string => $first->addSeconds($second)->toIso8601String(), range(0, $minutes * 60, 5));
        $column = static fn (string $value): string => implode("\n", array_fill(0, count($times), $value));

        return ['hr' => $column('150'), 'hr_time' => implode("\n", $times), 'hr_source' => $column('Apple Watch'), 'km' => $column('0,0125'), 'km_time' => implode("\n", $times), 'km_source' => $column('Apple Watch')];
    }

    private function onlyId(): string
    {
        $id = DB::table('person_workouts')->value('id');
        $this->assertIsString($id);

        return $id;
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/people/workouts')->assertUnauthorized();
        $this->getJson('/api/people/workouts/'.Str::uuid())->assertUnauthorized();
        $this->deleteJson('/api/people/workouts/'.Str::uuid())->assertUnauthorized();
        $this->getJson('/api/people/feed')->assertUnauthorized();
        $this->postJson('/api/people/feed')->assertUnauthorized();
        $this->putJson('/api/people/feed/shared', ['shared' => true])->assertUnauthorized();
        $this->deleteJson('/api/people/feed')->assertUnauthorized();
    }

    public function test_receiving_needs_a_valid_token(): void
    {
        $this->postJson('/api/people/receive', $this->samples())->assertUnauthorized();
        $this->postJson('/api/people/receive', [...$this->samples(), 'token' => 'watch_'.str_repeat('a', 40)])->assertUnauthorized();
        $this->postJson('/api/people/receive', [...$this->samples(), 'token' => ['x']])->assertUnauthorized();
        $this->assertDatabaseCount('person_workouts', 0);
    }

    public function test_a_workout_stays_private_until_its_person_shares_it(): void
    {
        $partner = User::factory()->create(['name' => 'Partner']);
        $viewer = User::factory()->create();
        $token = $this->connect($partner);
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk()->assertJsonPath('workouts', 1);

        $list = $this->actingAs($partner)->getJson('/api/people/workouts')->assertOk()->assertJsonCount(1, 'workouts')
            ->assertJsonPath('workouts.0.own', true)->assertJsonPath('workouts.0.sport', 'run')->assertJsonPath('workouts.0.startedAt', 1798480800000)
            ->assertJsonPath('workouts.0.seconds', 1800)->assertJsonPath('workouts.0.distance', 4513)->assertJsonPath('workouts.0.avgHr', 150)->assertJsonMissingPath('workouts.0.streams');
        $url = '/api/people/workouts/'.$this->onlyId();
        $this->getJson($url)->assertOk()->assertJsonCount(361, 'streams.hr');
        $this->assertSame($this->onlyId(), $list->json('workouts.0.id'));

        $this->actingAs($viewer)->getJson('/api/people/workouts')->assertOk()->assertJsonCount(0, 'workouts');
        $this->getJson($url)->assertNotFound();

        $this->actingAs($partner)->putJson('/api/people/feed/shared', ['shared' => 'maybe'])->assertUnprocessable();
        $this->putJson('/api/people/feed/shared', ['shared' => true])->assertOk()->assertJsonPath('shared', true)->assertJsonPath('active', true);
        $this->actingAs($viewer)->getJson('/api/people/workouts')->assertOk()->assertJsonPath('workouts.0.person', 'Partner')->assertJsonPath('workouts.0.own', false);
        $this->getJson($url)->assertOk();
        $this->deleteJson($url)->assertNotFound();

        $this->actingAs($partner)->putJson('/api/people/feed/shared', ['shared' => false])->assertOk();
        $this->actingAs($viewer)->getJson($url)->assertNotFound();

        // Nothing in the data the statistics, programmes and records are made of.
        $this->assertDatabaseCount('activities', 0);
        $this->assertDatabaseCount('history', 0);
    }

    public function test_the_same_days_again_give_no_second_workout_and_the_longest_version_stays(): void
    {
        $token = $this->connect(User::factory()->create());
        foreach ([$this->samples(minutes: 15), $this->samples(), $this->samples('2026-12-28T19:12:00+01:00', 18)] as $samples) {
            $this->postJson('/api/people/receive', ['token' => $token, ...$samples])->assertOk();
        }
        $this->assertDatabaseCount('person_workouts', 1);
        $this->assertDatabaseHas('person_workouts', ['distance_m' => 4513]);
    }

    public function test_what_the_watch_measured_before_the_feed_is_left_out(): void
    {
        $token = $this->connect(User::factory()->create());
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples('2026-12-28T09:00:00+01:00')])->assertOk()->assertJsonPath('workouts', 0);
        $this->assertDatabaseCount('person_workouts', 0);
    }

    public function test_the_settings_say_what_the_last_delivery_came_to(): void
    {
        $user = User::factory()->create();
        $token = $this->connect($user);
        $this->postJson('/api/people/receive', ['token' => $token, 'hr' => ''])->assertOk();
        $this->actingAs($user)->getJson('/api/people/feed')->assertJsonPath('lastResult', 'Er kwam geen hartslag mee. Meestal was de iPhone vergrendeld; de volgende keer gaat het vanzelf goed.');
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples(), 'hr_time' => '28 dec'])->assertUnprocessable();
        $this->getJson('/api/people/feed')->assertJsonPath('lastResult', 'Hartslag: 361 waarden, 1 tijden en 361 bronnen. Kijk in de opdracht of elk veld de juiste variabele heeft.');
    }

    public function test_a_removed_workout_stays_removed(): void
    {
        $user = User::factory()->create();
        $token = $this->connect($user);
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk();
        $url = '/api/people/workouts/'.$this->onlyId();
        $this->actingAs($user)->deleteJson($url)->assertOk();
        $this->deleteJson($url)->assertNotFound();
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk();
        $this->getJson('/api/people/workouts')->assertOk()->assertJsonCount(0, 'workouts');
    }

    public function test_a_new_token_replaces_the_old_one_and_switching_off_stops_the_feed(): void
    {
        $user = User::factory()->create();
        $old = $this->connect($user);
        $new = $this->actingAs($user)->postJson('/api/people/feed')->assertOk()->json('token');
        $this->assertIsString($new);
        $this->postJson('/api/people/receive', ['token' => $old])->assertUnauthorized();
        $this->postJson('/api/people/receive', ['token' => $new, ...$this->samples()])->assertOk()->assertJsonPath('workouts', 1);

        $this->assertStringNotContainsString($new, (string) $this->getJson('/api/people/feed')->assertOk()->getContent());
        $this->deleteJson('/api/people/feed')->assertOk()->assertJsonPath('active', false);
        $this->postJson('/api/people/receive', ['token' => $new])->assertUnauthorized();
        $this->getJson('/api/people/workouts')->assertJsonCount(1, 'workouts');
    }

    public function test_a_workout_comes_with_what_is_needed_to_draw_and_judge_it(): void
    {
        $partner = User::factory()->create(['athlete' => 'female', 'birth_year' => null]);
        $other = User::factory()->create(['athlete' => 'male', 'birth_year' => 1990]);
        $token = $this->connect($partner);
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk();
        $url = '/api/people/workouts/'.$this->onlyId();

        $this->actingAs($partner)->getJson($url)->assertOk()->assertJsonPath('athlete', 'female')->assertJsonPath('otherAthlete', null)
            ->assertJsonPath('heartMax', null)->assertJsonMissingPath('birth_year')->assertJsonMissingPath('birthYear');

        $this->actingAs($other)->putJson('/api/people/feed/shared', ['shared' => true])->assertOk();
        $this->actingAs($partner)->getJson($url)->assertJsonPath('otherAthlete', 'male');

        $partner->forceFill(['birth_year' => 1986])->save();
        $this->getJson($url)->assertJsonPath('heartMax', 180);
        DB::table('person_workouts')->update(['max_hr' => 187]);
        $this->getJson($url)->assertJsonPath('heartMax', 187);
        DB::table('person_workouts')->update(['max_hr' => 230]);
        $this->getJson($url)->assertJsonPath('heartMax', 180);

        User::factory()->create(['athlete' => 'female']);
        $this->getJson($url)->assertJsonPath('otherAthlete', null);
    }
}
