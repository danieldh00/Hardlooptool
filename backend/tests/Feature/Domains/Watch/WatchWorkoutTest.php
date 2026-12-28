<?php

namespace Tests\Feature\Domains\Watch;

use App\Domains\Watch\WorkoutFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use InvalidArgumentException;
use Tests\TestCase;

final class WatchWorkoutTest extends TestCase
{
    use RefreshDatabase;

    private const PLAN = ['name' => 'Test', 'warmup' => ['seconds' => 300], 'blocks' => [['times' => 2, 'steps' => [['purpose' => 'work', 'goal' => ['meters' => 400]], ['purpose' => 'recovery', 'goal' => ['open' => true]]]]], 'cooldown' => ['seconds' => 300]];

    public function test_needs_login(): void
    {
        $this->getJson('/api/watch/abc.workout')->assertUnauthorized();
    }

    public function test_own_training_downloads_as_workout_file(): void
    {
        $this->actingAs(User::factory()->create())->postJson('/api/sync', ['trainings' => [[
            'id' => '5o2k1m1t4m1607460l52', 'updatedAt' => (int) (microtime(true) * 1000), 'name' => 'Rondje',
            'items' => [
                ['type' => 'step', 'kind' => 'warmup', 'duration' => 300],
                ['type' => 'repeat', 'times' => 2, 'steps' => [['type' => 'step', 'kind' => 'fast', 'duration' => 60, 'distance' => 400], ['type' => 'step', 'kind' => 'easy', 'duration' => 60]]],
                ['type' => 'step', 'kind' => 'cooldown', 'duration' => 300],
            ],
        ]]])->assertOk();

        $response = $this->get('/api/watch/5o2k1m1t4m1607460l52.workout')->assertOk();
        $this->assertSame('application/octet-stream', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('attachment; filename="training.workout"', (string) $response->headers->get('Content-Disposition'));
        $this->assertSame(WorkoutFile::encode([
            'name' => 'Rondje', 'warmup' => ['seconds' => 300],
            'blocks' => [['times' => 2, 'steps' => [['purpose' => 'work', 'goal' => ['meters' => 400]], ['purpose' => 'recovery', 'goal' => ['seconds' => 60]]]]],
            'cooldown' => ['seconds' => 300],
        ]), $response->getContent());
    }

    public function test_a_training_for_two_goes_by_the_time(): void
    {
        $now = (int) (microtime(true) * 1000);
        $items = [['type' => 'step', 'kind' => 'fast', 'duration' => 60, 'distance' => 200], ['type' => 'step', 'kind' => 'easy', 'duration' => 105, 'distance' => 200]];
        $training = static fn (string $id, array $more): array => $more + ['id' => $id, 'updatedAt' => $now, 'name' => 'Rondje', 'items' => $items];
        $this->actingAs(User::factory()->create())->postJson('/api/sync', ['trainings' => [
            $training('coach-0001', ['planId' => 'plan-1']), $training('copy-0001', ['fromPreset' => 'sp5k2-w1-t1']), $training('own-00001', ['fromPreset' => 'pyramid']),
        ]])->assertOk();
        $file = static fn (string $unit, int $work, int $rest): string => WorkoutFile::encode(['name' => 'Rondje', 'blocks' => [
            ['times' => 1, 'steps' => [['purpose' => 'work', 'goal' => [$unit => $work]]]], ['times' => 1, 'steps' => [['purpose' => 'recovery', 'goal' => [$unit => $rest]]]],
        ]]);
        $sent = fn (string $id): string => (string) $this->get("/api/watch/{$id}.workout")->assertOk()->getContent();

        $this->assertSame($file('meters', 200, 200), $sent('coach-0001'));
        $this->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => $now, 'runners' => ['fast' => 'Loper', 'steady' => 'Partner', 'steadyTime' => null]]]])->assertOk();
        $this->assertSame($file('seconds', 60, 105), $sent('coach-0001'));
        $this->assertSame($file('seconds', 60, 105), $sent('copy-0001'));
        $this->assertSame($file('meters', 200, 200), $sent('own-00001'));
    }

    public function test_preset_uses_the_plan_from_the_query(): void
    {
        $plan = rtrim(strtr(base64_encode((string) json_encode(self::PLAN)), '+/', '-_'), '=');
        $user = User::factory()->create();
        $response = $this->actingAs($user)->get('/api/watch/preset-pyramid.workout?plan='.$plan)->assertOk();
        $this->assertSame(WorkoutFile::encode(self::PLAN), $response->getContent());

        $this->actingAs($user)->getJson('/api/watch/preset-pyramid.workout')->assertNotFound()->assertJsonPath('error', 'not_found');
        $this->actingAs($user)->getJson('/api/watch/unknown.workout')->assertNotFound();
    }

    public function test_invalid_plan_gives_400(): void
    {
        $plan = rtrim(strtr(base64_encode((string) json_encode(['name' => 'X', 'blocks' => [['steps' => [['purpose' => 'x', 'goal' => ['seconds' => 5]]]]]])), '+/', '-_'), '=');
        $this->actingAs(User::factory()->create())->getJson('/api/watch/preset-x.workout?plan='.$plan)->assertStatus(400)->assertJsonPath('error', 'invalid_workout');
    }

    public function test_encoder_bytes_and_limits(): void
    {
        $file = WorkoutFile::encode(['name' => 'A', 'blocks' => [['steps' => [['purpose' => 'work', 'goal' => ['seconds' => 90]]]]]]);
        $this->assertSame(WorkoutFile::encode(['name' => 'A', 'blocks' => [['steps' => [['purpose' => 'work', 'goal' => ['seconds' => 90]]]]]]), $file);
        // Header: field 9 (tag 0x4a), 36-char uuid; trailer: field 1000 = 1, field 1002 = 5.
        $this->assertSame("\x4a\x24", substr($file, 0, 2));
        $this->assertStringEndsWith("\xc0\x3e\x01\xd0\x3e\x05", $file);
        $this->assertStringContainsString("\x08\x25\x10\x03\x1a\x01A", $file);

        $this->expectException(InvalidArgumentException::class);
        WorkoutFile::encode(['name' => '', 'blocks' => []]);
    }

    public function test_encoder_matches_the_previous_app_byte_for_byte(): void
    {
        $plan = ['name' => 'Rondje', 'warmup' => ['seconds' => 300], 'blocks' => [
            ['times' => 2, 'steps' => [['purpose' => 'work', 'goal' => ['meters' => 400]], ['purpose' => 'recovery', 'goal' => ['open' => true]]]],
            ['times' => 1, 'steps' => [['purpose' => 'work', 'goal' => ['seconds' => 90]]]],
        ], 'cooldown' => ['seconds' => 300]];
        // Output of encodeWorkoutFile() of the previous app for this plan.
        $expected = '4a2430423730353638432d443943322d343043422d393830352d4533383733374232303246325a72082510031a06526f6e646a6522110a0f0801120b0801110000000000c072402a230a15080112110a0f0803220b08011100000000000079400a08080212040a02080410022a190a15080112110a0f0801120b0801110000000000805640100132110a0f0801120b0801110000000000c07240c03e01d03e05';
        $this->assertSame($expected, bin2hex(WorkoutFile::encode($plan)));
    }

    public function test_only_runs_go_to_the_watch(): void
    {
        $this->actingAs(User::factory()->create())->postJson('/api/sync', ['trainings' => [[
            'id' => 'swim-0001', 'updatedAt' => (int) (microtime(true) * 1000), 'name' => 'Baantjes', 'sport' => 'swim', 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 300]],
        ]]])->assertOk();

        $this->getJson('/api/watch/swim-0001.workout')->assertStatus(400)->assertJsonPath('error', 'invalid_workout');
    }
}
