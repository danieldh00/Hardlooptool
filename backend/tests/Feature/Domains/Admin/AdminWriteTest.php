<?php

namespace Tests\Feature\Domains\Admin;

use App\Models\User;
use Illuminate\Support\Facades\DB;

final class AdminWriteTest extends AdminTestCase
{
    /**
     * @return array<string, string>
     */
    private function auth(): array
    {
        return $this->bearer($this->token());
    }

    public function test_create_returns_201_with_server_chosen_id_and_version(): void
    {
        $headers = $this->auth();

        $response = $this->postJson('/api/admin/v1/trainings', $this->training('Nieuw') + ['id' => 'ignored', 'version' => 5, 'totalDuration' => 1], $headers)->assertCreated();

        $this->assertNotSame('ignored', $this->idOf($response));
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{16}$/', (string) $this->idOf($response));
        $this->assertSame($response->json('updatedAt'), $this->versionOf($response));
        $this->assertSame(600, $response->json('totalDuration'));
        $this->assertSame('', $response->json('notes'));
        $this->getJson('/api/admin/v1/trainings/'.$this->idOf($response), $headers)->assertOk()->assertJson(['name' => 'Nieuw']);
    }

    public function test_created_record_reaches_the_apps_sync_with_a_newer_changed_at(): void
    {
        $headers = $this->auth();
        $this->actingAs(User::factory()->create());
        $this->postJson('/api/sync', ['trainings' => [['id' => 'train-0001', 'updatedAt' => self::T, 'name' => 'App', 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 60]]]]])->assertOk();
        $last = DB::table('trainings')->selectRaw('(extract(epoch from max(changed_at)) * 1000)::bigint as last')->value('last');
        $this->assertIsNumeric($last);
        $before = (int) $last;

        $created = $this->postJson('/api/admin/v1/trainings', $this->training(), $headers)->assertCreated();

        $this->assertGreaterThan($before, $created->json('changedAt'));
        $snapshot = $this->getJson('/api/sync')->json('trainings');
        $this->assertIsArray($snapshot);
        $this->assertContains($this->idOf($created), array_column($snapshot, 'id'));
    }

    public function test_invalid_input_is_400_with_a_message(): void
    {
        $headers = $this->auth();

        $this->postJson('/api/admin/v1/trainings', ['name' => 5, 'items' => []], $headers)
            ->assertStatus(400)->assertJson(['error' => 'invalid_request', 'message' => "Veld 'name' moet tekst zijn"]);
        $this->postJson('/api/admin/v1/trainings', ['name' => str_repeat('x', 81), 'items' => []], $headers)
            ->assertStatus(400)->assertJson(['message' => "Veld 'name' mag maximaal 80 tekens zijn"]);
        $this->postJson('/api/admin/v1/trainings', ['name' => 'Leeg', 'items' => []], $headers)->assertStatus(400);
        $this->postJson('/api/admin/v1/history', ['startedAt' => 1.5, 'elapsed' => 1, 'planned' => 1], $headers)
            ->assertStatus(400)->assertJson(['message' => "Veld 'startedAt' moet een geheel getal zijn"]);
        $this->postJson('/api/admin/v1/history', ['startedAt' => self::T, 'elapsed' => 1, 'planned' => 1, 'painArea' => 'oor'], $headers)
            ->assertStatus(400)->assertJson(['message' => "Veld 'painArea' heeft een onbekende waarde"]);
        $this->postJson('/api/admin/v1/history', ['startedAt' => self::T, 'elapsed' => 1, 'planned' => 1, 'completed' => null], $headers)
            ->assertStatus(400)->assertJson(['message' => "Veld 'completed' moet true of false zijn"]);
        $this->postJson('/api/admin/v1/history', ['startedAt' => self::T, 'elapsed' => 1, 'planned' => 1, 'rpe' => 11], $headers)
            ->assertStatus(400)->assertJson(['message' => "Veld 'rpe' mag hoogstens 10 zijn"]);
        $this->postJson('/api/admin/v1/history', ['startedAt' => self::T, 'elapsed' => 1, 'planned' => 1, 'trainingId' => 'x'], $headers)
            ->assertStatus(400)->assertJson(['message' => "Veld 'trainingId' is geen geldig id"]);
    }

    public function test_body_must_be_a_json_object(): void
    {
        $headers = $this->auth();

        $this->call('POST', '/api/admin/v1/trainings', [], [], [], $this->transformHeadersToServerVars($headers) + ['CONTENT_TYPE' => 'application/json'], '{kapot')
            ->assertStatus(400)->assertJson(['error' => 'invalid_json']);
        $this->call('POST', '/api/admin/v1/trainings', [], [], [], $this->transformHeadersToServerVars($headers) + ['CONTENT_TYPE' => 'application/json'], '[1]')
            ->assertStatus(400)->assertJson(['error' => 'invalid_request', 'message' => 'Verwacht een JSON-object']);
    }

    public function test_update_needs_if_match_and_keeps_fields_that_are_not_sent(): void
    {
        $headers = $this->auth();
        $created = $this->postJson('/api/admin/v1/trainings', $this->training() + ['notes' => 'blijft'], $headers)->assertCreated();
        $id = $this->idOf($created);

        $this->putJson("/api/admin/v1/trainings/{$id}", ['name' => 'Nieuw'], $headers)->assertStatus(428)->assertJson(['error' => 'precondition_required']);

        $updated = $this->putJson("/api/admin/v1/trainings/{$id}", ['name' => 'Nieuw'], $headers + ['If-Match' => '"'.$this->versionOf($created).'"'])->assertOk();
        $this->assertSame('Nieuw', $updated->json('name'));
        $this->assertSame('blijft', $updated->json('notes'));
        $this->assertGreaterThan($this->versionOf($created), $this->versionOf($updated));
        $this->assertGreaterThan($created->json('changedAt'), $updated->json('changedAt'));
    }

    public function test_a_fetched_item_can_be_sent_back_unchanged(): void
    {
        $headers = $this->auth();
        $created = $this->postJson('/api/admin/v1/trainings', $this->training(), $headers)->assertCreated();
        $item = $created->json();
        $this->assertIsArray($item);

        $this->putJson('/api/admin/v1/trainings/'.$this->idOf($created), $item, $headers + ['If-Match' => (string) $this->versionOf($created)])
            ->assertOk()->assertJson(['name' => 'Rustig']);
    }

    public function test_stale_version_is_412_with_the_current_item(): void
    {
        $headers = $this->auth();
        $created = $this->postJson('/api/admin/v1/trainings', $this->training(), $headers)->assertCreated();
        $id = $this->idOf($created);
        $this->putJson("/api/admin/v1/trainings/{$id}", ['name' => 'Eerst'], $headers + ['If-Match' => (string) $this->versionOf($created)])->assertOk();

        $this->putJson("/api/admin/v1/trainings/{$id}", ['name' => 'Te laat'], $headers + ['If-Match' => (string) $this->versionOf($created)])
            ->assertStatus(412)->assertJson(['error' => 'version_conflict', 'current' => ['id' => $id, 'name' => 'Eerst']]);
        $this->deleteJson("/api/admin/v1/trainings/{$id}", [], $headers + ['If-Match' => 'abc'])->assertStatus(412);
    }

    public function test_update_of_a_missing_or_deleted_record_is_404(): void
    {
        $headers = $this->auth();

        $this->putJson('/api/admin/v1/trainings/niet-bestaand', ['name' => 'x'], $headers + ['If-Match' => '1'])->assertNotFound();
        $this->putJson('/api/admin/v1/trainings/bad!id', ['name' => 'x'], $headers + ['If-Match' => '1'])->assertNotFound();
    }

    public function test_delete_writes_a_tombstone(): void
    {
        $headers = $this->auth();
        $created = $this->postJson('/api/admin/v1/trainings', $this->training(), $headers)->assertCreated();
        $id = $this->idOf($created);

        $this->deleteJson("/api/admin/v1/trainings/{$id}", [], $headers)->assertStatus(428);
        $this->deleteJson("/api/admin/v1/trainings/{$id}", [], $headers + ['If-Match' => (string) $this->versionOf($created)])->assertNoContent();

        $tombstone = $this->getJson("/api/admin/v1/trainings/{$id}", $headers)->assertOk();
        $this->assertTrue($tombstone->json('deleted'));
        $this->assertGreaterThan($this->versionOf($created), $this->versionOf($tombstone));
        $this->assertArrayNotHasKey('name', (array) $tombstone->json());
        $this->deleteJson("/api/admin/v1/trainings/{$id}", [], $headers + ['If-Match' => (string) $this->versionOf($tombstone)])->assertNotFound();
    }

    public function test_profile_can_be_changed_and_vdot_is_computed(): void
    {
        $headers = $this->auth();
        $this->actingAs(User::factory()->create());
        $this->postJson('/api/sync', ['profile' => [['id' => 'athlete', 'updatedAt' => self::T, 'raceDistance' => 5000, 'raceTime' => 1800]]])->assertOk();
        $current = $this->getJson('/api/admin/v1/profile/athlete', $headers)->assertOk();
        $this->assertSame(30.8, $current->json('vdot'));

        $changed = $this->putJson('/api/admin/v1/profile/athlete', ['maxHr' => 188, 'vdot' => 99], $headers + ['If-Match' => (string) $this->versionOf($current)])->assertOk();

        $this->assertSame(188, $changed->json('maxHr'));
        $this->assertSame(5000, $changed->json('raceDistance'));
        $this->assertSame(30.8, $changed->json('vdot'));
    }

    public function test_history_fields_the_api_does_not_know_survive_an_update(): void
    {
        $headers = $this->auth();
        $this->actingAs(User::factory()->create());
        $this->postJson('/api/sync', ['history' => [[
            'id' => 'run-00001', 'updatedAt' => self::T, 'startedAt' => self::T - 1000, 'elapsed' => 100, 'planned' => 100, 'completed' => true,
            'activityId' => 'strava-1', 'stepLog' => ['steps' => [['kind' => 'run', 'duration' => 100]], 'marks' => [[self::T, 0, 1]]],
        ]]])->assertOk();
        $current = $this->getJson('/api/admin/v1/history/run-00001', $headers)->assertOk();

        $this->putJson('/api/admin/v1/history/run-00001', ['rpe' => 7, 'activityId' => 'x-nope'], $headers + ['If-Match' => (string) $this->versionOf($current)])
            ->assertOk()->assertJson(['rpe' => 7, 'activityId' => 'strava-1']);

        $snapshot = $this->getJson('/api/sync')->json('history.0');
        $this->assertIsArray($snapshot);
        $this->assertSame(100, $this->getJson('/api/sync')->json('history.0.stepLog.steps.0.duration'));
    }

    public function test_a_server_change_beats_a_device_with_a_fast_clock(): void
    {
        $headers = $this->auth();
        $this->actingAs(User::factory()->create());
        $ahead = (int) floor(microtime(true) * 1000) + 3_600_000;
        $this->postJson('/api/sync', ['trainings' => [['id' => 'train-0001', 'updatedAt' => $ahead, 'name' => 'Voor', 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 60]]]]])->assertOk();

        $changed = $this->putJson('/api/admin/v1/trainings/train-0001', ['name' => 'Na'], $headers + ['If-Match' => (string) $ahead])->assertOk();

        $this->assertSame($ahead + 1, $changed->json('version'));
        $this->assertSame('Na', $this->getJson('/api/sync')->json('trainings.0.name'));
    }
}
