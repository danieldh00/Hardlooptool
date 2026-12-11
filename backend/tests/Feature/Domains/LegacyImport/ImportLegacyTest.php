<?php

namespace Tests\Feature\Domains\LegacyImport;

use App\Models\User;
use App\Support\Sync\RecordMeta;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\PendingCommand;
use Tests\TestCase;

final class ImportLegacyTest extends TestCase
{
    use RefreshDatabase;

    private const T = 1_765_000_000_000;

    private string $file;

    protected function setUp(): void
    {
        parent::setUp();
        $this->file = tempnam(sys_get_temp_dir(), 'snap');
    }

    protected function tearDown(): void
    {
        @unlink($this->file);
        parent::tearDown();
    }

    /**
     * @param  array<string, mixed>  $options
     */
    private function importCommand(array $options): PendingCommand
    {
        $command = $this->artisan('hardlopen:import', $options);
        $this->assertInstanceOf(PendingCommand::class, $command);

        return $command;
    }

    /**
     * @param  array<string, mixed>  $over
     */
    private function writeSnapshot(array $over = []): void
    {
        $snapshot = array_merge([
            'trainings' => [
                ['id' => 'abc123', 'updatedAt' => self::T, 'changedAt' => self::T + 5, 'name' => 'Rustig', 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 600]]],
                ['id' => 'gone-01', 'updatedAt' => self::T, 'changedAt' => self::T + 6, 'deleted' => true],
            ],
            'history' => [
                ['id' => 'run-001', 'updatedAt' => self::T, 'changedAt' => self::T + 7, 'trainingId' => 'abc123', 'name' => 'Rustig', 'startedAt' => self::T - 1000, 'elapsed' => 600, 'planned' => 600, 'completed' => true, 'rpe' => 5, 'note' => null, 'painArea' => null, 'painLevel' => null, 'distance' => 1500, 'avgHr' => null, 'stepLog' => null, 'activityId' => null],
            ],
            'profile' => [['id' => 'athlete', 'updatedAt' => self::T, 'changedAt' => self::T + 8, 'maxHr' => 190]],
            'activities' => [
                ['id' => 'strava-1', 'updatedAt' => self::T, 'changedAt' => self::T + 9, 'source' => 'strava', 'name' => 'Loop', 'sport' => 'Run', 'startedAt' => self::T - 5000, 'distance' => 5000, 'movingTime' => 1500, 'bestEfforts' => ['1000' => 300]],
            ],
            'serverTime' => self::T,
        ], $over);
        file_put_contents($this->file, json_encode($snapshot));
    }

    public function test_dry_run_reports_counts_and_stores_nothing(): void
    {
        $this->writeSnapshot();

        $this->importCommand(['--file' => $this->file, '--dry-run' => true])
            ->expectsOutputToContain('Droogloop')
            ->expectsOutputToContain('Aantallen en records komen overeen.')
            ->assertSuccessful();

        $this->assertSame(0, DB::table('trainings')->count());
        $this->assertSame(0, DB::table('history')->count());
    }

    public function test_import_keeps_ids_versions_and_changed_at_and_is_idempotent(): void
    {
        $this->writeSnapshot();

        $this->importCommand(['--file' => $this->file])->assertSuccessful();
        $this->importCommand(['--file' => $this->file])->assertSuccessful();

        $this->assertSame(2, DB::table('trainings')->count());
        $this->assertSame(1, DB::table('history')->count());
        $this->assertSame(1, DB::table('profile')->count());
        $this->assertSame(1, DB::table('activities')->count());
        $this->assertSame(RecordMeta::uuid('trainings', 'abc123'), DB::table('trainings')->where('legacy_id', 'abc123')->value('id'));

        $this->actingAs(User::factory()->create());
        $snapshot = $this->getJson('/api/sync')->assertOk();
        $this->assertSame(self::T + 5, $snapshot->json('trainings.0.changedAt'));
        $this->assertSame(self::T, $snapshot->json('trainings.0.updatedAt'));
        $this->assertTrue($snapshot->json('trainings.1.deleted'));
        $this->assertSame([1000 => 300], $snapshot->json('activities.0.bestEfforts'));
        $this->assertSame('athlete', $snapshot->json('profile.0.id'));
    }

    public function test_every_record_is_kept_verbatim_including_unknown_fields_and_rejects(): void
    {
        $this->writeSnapshot(['trainings' => [
            ['id' => 'abc123', 'updatedAt' => self::T, 'changedAt' => self::T + 5, 'name' => 'Rustig', 'items' => [], 'futureField' => ['x' => 1]],
            ['id' => 'x', 'updatedAt' => self::T],
        ]]);

        $this->importCommand(['--file' => $this->file]);
        $this->importCommand(['--file' => $this->file]);

        $kept = DB::table('legacy_records')->where('collection', 'trainings')->get(['legacy_id', 'status', 'record']);
        $this->assertCount(2, $kept);
        $byId = $kept->keyBy('legacy_id');
        $this->assertSame('rejected', $byId['x']->status);
        $record = $byId['abc123']->record;
        $this->assertIsString($record);
        $decoded = json_decode($record, true);
        $this->assertIsArray($decoded);
        $this->assertSame(['x' => 1], $decoded['futureField'] ?? null);
    }

    public function test_a_record_edited_in_the_new_app_is_not_overwritten_by_a_later_import(): void
    {
        $this->writeSnapshot();
        $this->importCommand(['--file' => $this->file])->assertSuccessful();

        $this->actingAs(User::factory()->create());
        $this->postJson('/api/sync', ['trainings' => [['id' => 'abc123', 'updatedAt' => self::T + 100, 'name' => 'Aangepast', 'items' => [['type' => 'step', 'kind' => 'run', 'duration' => 300]]]]])->assertOk();

        $this->importCommand(['--file' => $this->file])->assertSuccessful();

        $this->assertSame('Aangepast', DB::table('trainings')->where('legacy_id', 'abc123')->value('name'));
    }

    public function test_invalid_records_are_reported_and_fail_the_command(): void
    {
        $this->writeSnapshot(['trainings' => [['id' => 'bad-001', 'updatedAt' => self::T, 'name' => '', 'items' => []]]]);

        $this->importCommand(['--file' => $this->file, '--dry-run' => true])
            ->expectsOutputToContain('bad-001 afgewezen')
            ->assertFailed();
    }

    public function test_unreadable_file_fails(): void
    {
        file_put_contents($this->file, 'geen json');

        $this->expectException(\RuntimeException::class);
        $this->importCommand(['--file' => $this->file])->run();
    }

    public function test_admin_token_hashes_are_carried_over_once(): void
    {
        $hash = hash('sha256', 'hlt_voorbeeld');
        $this->writeSnapshot(['adminTokens' => [
            ['id' => '0b0f0f0e-1111-4222-8333-444455556666', 'name' => 'Dashboard', 'scope' => 'read', 'hash' => $hash, 'hint' => 'beeld', 'createdAt' => self::T, 'revokedAt' => null],
            ['id' => 'x', 'name' => 'Kapot', 'scope' => 'admin', 'hash' => 'zzz', 'createdAt' => self::T],
        ]]);

        $this->importCommand(['--file' => $this->file])
            ->expectsOutputToContain('Admin-tokens: oud 2, overgenomen 1')
            ->assertSuccessful();
        $this->importCommand(['--file' => $this->file])
            ->expectsOutputToContain('Admin-tokens: oud 2, overgenomen 0')
            ->assertSuccessful();

        $row = DB::table('admin_tokens')->where('token_hash', $hash)->first();
        $this->assertNotNull($row);
        $this->assertSame('read', $row->scope);
        $this->assertSame('eeld', $row->hint);
        $this->assertSame(1, DB::table('admin_tokens')->count());
    }

    public function test_json_option_prints_only_the_result(): void
    {
        $this->writeSnapshot();

        $this->artisan('hardlopen:import', ['--file' => $this->file, '--dry-run' => true, '--json' => true])
            ->expectsOutputToContain('"dryRun":true')
            ->doesntExpectOutputToContain('Droogloop')
            ->assertSuccessful();
    }
}
