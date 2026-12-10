<?php

namespace Tests\Feature\Domains\Activities;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class HealthImportTest extends TestCase
{
    use RefreshDatabase;

    public function test_guest_gets_401_and_empty_or_oversized_lists_are_rejected(): void
    {
        $this->postJson('/api/activities/import', ['activities' => [['startedAt' => 1]]])->assertUnauthorized();
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/activities/import', ['activities' => []])->assertUnprocessable();
        $this->actingAs($user)->postJson('/api/activities/import', ['activities' => array_fill(0, 2001, ['startedAt' => 1])])->assertUnprocessable();
    }

    public function test_runs_are_imported_once_and_near_duplicates_are_skipped(): void
    {
        $user = User::factory()->create();
        $start = (time() - 86400) * 1000;
        $run = ['startedAt' => $start, 'distance' => 5000, 'movingTime' => 1500, 'elapsedTime' => 1500, 'name' => 'Hardlopen'];

        $this->actingAs($user)->postJson('/api/activities/import', ['activities' => [$run, [...$run, 'startedAt' => $start + 60_000], ['startedAt' => 'x'], [...$run, 'startedAt' => (time() + 86400) * 1000]]])
            ->assertOk()->assertJsonPath('imported', 1)->assertJsonPath('skipped', 3);
        $this->actingAs($user)->postJson('/api/activities/import', ['activities' => [$run]])->assertOk()->assertJsonPath('imported', 0);

        $activities = $this->getJson('/api/sync')->assertOk()->json('activities');
        $this->assertIsArray($activities);
        $this->assertCount(1, $activities);
        $first = $activities[0];
        $this->assertIsArray($first);
        $this->assertSame('health', $first['source'] ?? null);
        $id = $first['id'] ?? null;
        $this->assertIsString($id);
        $this->assertStringStartsWith('health-', $id);
    }
}
