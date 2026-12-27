<?php

namespace Tests\Feature\Domains\People;

use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\HttpFoundation\Response;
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
        $this->putJson('/api/people/feed/receiver', ['receiver' => (string) Str::uuid()])->assertUnauthorized();
        $this->putJson('/api/people/feed/person', ['athlete' => null, 'birthYear' => null])->assertUnauthorized();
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

    public function test_a_feed_delivers_to_the_chosen_account_which_then_shares(): void
    {
        $maker = User::factory()->create(['name' => 'Maker']);
        $partner = User::factory()->create(['name' => 'Partner']);
        $this->actingAs($maker)->getJson('/api/people/feed')->assertOk()->assertJsonPath('receiver', $maker->id)->assertJsonPath('other', null)->assertJsonCount(2, 'people')->assertJsonMissingPath('people.0.email');
        $this->putJson('/api/people/feed/receiver', ['receiver' => $partner->id])->assertOk()->assertJsonPath('receiver', $partner->id)->assertJsonPath('active', false)
            ->assertJsonPath('other.name', 'Partner')->assertJsonPath('other.shared', true)->assertJsonPath('shared', false);
        $token = $this->connect($maker);
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk()->assertJsonPath('workouts', 1);
        $this->assertDatabaseHas('person_workouts', ['user_id' => $partner->id]);

        $url = '/api/people/workouts/'.$this->onlyId();
        $this->actingAs($maker)->getJson('/api/people/feed')->assertJsonPath('lastResult', '1 training gevonden.');
        $this->getJson($url)->assertOk()->assertJsonPath('person', 'Partner')->assertJsonPath('own', false);
        $this->deleteJson($url)->assertNotFound();

        // The partner sees where it comes from and can stop sharing. Choosing that person again does not undo it.
        $this->actingAs($partner)->getJson('/api/people/feed')->assertJsonPath('active', false)->assertJsonPath('senders', ['Maker'])->assertJsonPath('shared', true);
        $this->getJson('/api/people/workouts')->assertJsonPath('workouts.0.own', true);
        $this->putJson('/api/people/feed/shared', ['shared' => false])->assertOk();
        $this->actingAs($maker)->putJson('/api/people/feed/receiver', ['receiver' => $maker->id])->assertOk();
        $this->putJson('/api/people/feed/receiver', ['receiver' => $partner->id])->assertOk()->assertJsonPath('other.shared', false);
        $this->getJson($url)->assertNotFound();
    }

    public function test_an_own_workout_shows_without_a_feed_of_the_own_account(): void
    {
        $maker = User::factory()->create();
        $partner = User::factory()->create();
        $this->actingAs($maker)->putJson('/api/people/feed/receiver', ['receiver' => $partner->id])->assertOk();
        $this->postJson('/api/people/receive', ['token' => $this->connect($maker), ...$this->samples()])->assertOk();
        DB::table('person_feeds')->where('user_id', $partner->id)->delete();
        $this->actingAs($partner)->getJson('/api/people/workouts')->assertOk()->assertJsonCount(1, 'workouts');
    }

    public function test_who_sets_up_the_feed_fills_in_the_details_of_the_other_person(): void
    {
        $maker = User::factory()->create(['athlete' => 'male', 'birth_year' => 1980]);
        $partner = User::factory()->create();
        $details = ['athlete' => 'female', 'birthYear' => 1986];
        $this->actingAs($maker)->putJson('/api/people/feed/person', $details)->assertForbidden();
        $this->putJson('/api/people/feed/receiver', ['receiver' => $partner->id])->assertOk();
        $this->putJson('/api/people/feed/person', ['athlete' => 'x', 'birthYear' => 1800])->assertUnprocessable()->assertJsonValidationErrors(['athlete', 'birthYear']);
        $this->putJson('/api/people/feed/person', [])->assertUnprocessable();
        $this->putJson('/api/people/feed/person', $details)->assertOk()->assertJsonPath('other.athlete', 'female')->assertJsonPath('other.birthYear', 1986);
        $this->assertDatabaseHas('users', ['id' => $partner->id, 'athlete' => 'female', 'birth_year' => 1986]);
        $this->assertDatabaseHas('users', ['id' => $maker->id, 'athlete' => 'male', 'birth_year' => 1980]);

        $this->putJson('/api/people/feed/receiver', ['receiver' => $maker->id])->assertOk();
        $this->putJson('/api/people/feed/person', $details)->assertForbidden();
    }

    public function test_another_receiver_gets_only_what_is_done_from_then_on_with_the_same_token(): void
    {
        $maker = User::factory()->create();
        $partner = User::factory()->create();
        $token = $this->connect($maker);
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk();
        $this->actingAs($maker)->putJson('/api/people/feed/receiver', ['receiver' => $partner->id])->assertOk();
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk()->assertJsonPath('workouts', 0);
        $this->travelTo(CarbonImmutable::parse('2026-12-29T21:00:00+01:00'));
        // Choosing the same person again changes nothing, so a workout that still has to come in is not lost.
        $this->putJson('/api/people/feed/receiver', ['receiver' => $partner->id])->assertOk();
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples('2026-12-29T19:00:00+01:00')])->assertOk()->assertJsonPath('workouts', 1);
        $this->assertSame([$maker->id, $partner->id], DB::table('person_workouts')->orderBy('started_at')->pluck('user_id')->all());

        $this->putJson('/api/people/feed/receiver', ['receiver' => $maker->id])->assertOk()->assertJsonPath('receiver', $maker->id);
    }

    public function test_the_receiver_has_to_be_an_account(): void
    {
        $this->actingAs(User::factory()->create());
        foreach (['', 'partner', (string) Str::uuid(), ['x']] as $receiver) {
            $this->putJson('/api/people/feed/receiver', ['receiver' => $receiver])->assertUnprocessable();
        }
        $this->assertDatabaseCount('person_feeds', 0);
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

    /** A GPX file as WorkoutGPX makes it: north along a meridian at 3 m/s, a point every two seconds, a pause halfway. */
    private function gpx(string $start = self::START, string $source = 'Apple Watch (Watch6,7) via Workout', bool $heart = true): string
    {
        $first = CarbonImmutable::parse($start)->utc();
        $segment = static fn (int $from, int $to): string => '<trkseg>'.implode('', array_map(static fn (int $s): string => sprintf(
            '<trkpt lat="%.7F" lon="5.8000000"><ele>12.%d</ele><time>%s</time>%s</trkpt>',
            52.4 + $s * 3 / 111_195, $s % 10, $first->addSeconds($s)->format('Y-m-d\TH:i:s\Z'),
            $heart ? '<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>150</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>' : '',
        ), range($from, $to, 2))).'</trkseg>';

        return '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="WorkoutGPX" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v2">'
            .'<trk><name>Running</name><src>'.$source.'</src><type>running</type>'.$segment(0, 600).$segment(700, 1300).'</trk></gpx>';
    }

    /**
     * As the Shortcuts app sends it: a form with a file, without asking for JSON.
     *
     * @return TestResponse<Response>
     */
    private function sendFile(string $token, string $gpx): TestResponse
    {
        return $this->post('/api/people/receive', ['token' => $token, 'gpx' => UploadedFile::fake()->createWithContent('Running.gpx', $gpx)]);
    }

    public function test_a_gpx_file_gives_a_workout_with_its_route(): void
    {
        $user = User::factory()->create();
        $token = $this->connect($user);
        $this->sendFile($token, $this->gpx())->assertOk()->assertExactJson(['workouts' => 1, 'message' => 'Training met route ontvangen.']);

        $workout = $this->actingAs($user)->getJson('/api/people/workouts/'.$this->onlyId())->assertOk()
            ->assertJsonPath('sport', 'run')->assertJsonPath('startedAt', 1798480800000)->assertJsonPath('seconds', 1300)
            ->assertJsonPath('avgHr', 150)->assertJsonPath('streams.ll.0', [52.4, 5.8])->assertJsonPath('streams.alt.1', 12.2);
        // Twice 1800 metres; the 300 metres during the pause were not recorded.
        $this->assertEqualsWithDelta(3600, $workout->json('distance'), 10);
        $this->assertCount(602, (array) $workout->json('streams.ll'));
    }

    public function test_a_route_replaces_the_same_workout_without_one_and_is_not_replaced_by_it(): void
    {
        $token = $this->connect(User::factory()->create());
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk();
        $this->sendFile($token, $this->gpx())->assertOk();
        $this->postJson('/api/people/receive', ['token' => $token, ...$this->samples()])->assertOk();
        $this->assertSame(1, DB::table('person_workouts')->whereRaw("streams->'ll' is not null")->count());
        $this->assertDatabaseCount('person_workouts', 1);
    }

    /** @return array<string, array{string, string}> */
    public static function refusedFiles(): array
    {
        $entity = '<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY x SYSTEM "file:///etc/hostname">]><gpx><trk><name>&x;</name></trk></gpx>';

        return [
            'no file' => ['', 'Er kwam geen GPX-bestand mee'],
            'document type' => [$entity, 'Er kwam geen GPX-bestand mee'],
            'cut off' => ['<gpx><trk><trkseg>', 'niet leesbaar'],
            'no points' => ['<gpx><trk></trk></gpx>', 'geen route met tijden'],
        ];
    }

    #[DataProvider('refusedFiles')]
    public function test_an_unusable_file_is_refused_with_a_reason(string $gpx, string $reason): void
    {
        $user = User::factory()->create();
        $token = $this->connect($user);
        $this->postJson('/api/people/receive', ['token' => $token, 'gpx' => $gpx])->assertUnprocessable();
        $result = $this->actingAs($user)->getJson('/api/people/feed')->json('lastResult');
        $this->assertIsString($result);
        $this->assertStringContainsString($reason, $result);
    }

    public function test_files_from_another_watch_without_heart_rate_or_from_before_the_feed_are_left_out(): void
    {
        $token = $this->connect(User::factory()->create());
        $this->sendFile($token, $this->gpx(source: 'Garmin Connect'))->assertUnprocessable();
        $this->sendFile($token, $this->gpx(heart: false))->assertUnprocessable();
        $this->sendFile($token, $this->gpx('2026-12-28T09:00:00+01:00'))->assertOk()->assertJsonPath('workouts', 0);
        $this->sendFile('watch_'.str_repeat('a', 40), $this->gpx())->assertUnauthorized();
        $this->assertDatabaseCount('person_workouts', 0);
    }
}
