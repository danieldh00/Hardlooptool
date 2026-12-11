<?php

namespace Tests\Feature\Domains\System;

use App\Domains\Audit\AuditEntry;
use App\Domains\System\CheckLatestReleaseJob;
use App\Domains\System\LatestRelease;
use App\Domains\System\UpdateRequest;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

/**
 * Settings > Version and updates: /api/system/*.
 */
final class SystemUpdateTest extends TestCase
{
    use RefreshDatabase;

    private const PASSWORD = 'een-lang-beheerwachtwoord';

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->user = User::factory()->create(['password' => Hash::make('account-wachtwoord-123')]);
        $this->withHeaders(['Referer' => 'http://localhost/', 'Origin' => 'http://localhost']);
        RateLimiter::clear('admin-password');
        config(['app.version' => '1.2.0', 'app.channel' => 'stable']);
    }

    private function unlock(): void
    {
        $this->actingAs($this->user);
        $this->postJson('/api/access/password', ['accessCode' => 'account-wachtwoord-123', 'newPassword' => self::PASSWORD])->assertOk();
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/system/version')->assertUnauthorized();
        $this->postJson('/api/system/check')->assertUnauthorized();
        $this->postJson('/api/system/update', ['password' => 'x'])->assertUnauthorized();
    }

    public function test_version_shows_the_running_version_and_a_newer_release(): void
    {
        Cache::forever('system.latest_release', ['version' => '1.3.0', 'url' => 'https://example.test/r', 'publishedAt' => null, 'checkedAt' => 1_765_000_000]);
        $this->actingAs($this->user);

        $this->getJson('/api/system/version')->assertOk()->assertJson([
            'version' => '1.2.0',
            'commit' => null,
            'channel' => 'stable',
            'updateAvailable' => true,
            'latest' => ['version' => '1.3.0'],
            'update' => null,
        ]);
    }

    public function test_no_update_when_up_to_date_and_commit_for_master_builds(): void
    {
        Cache::forever('system.latest_release', ['version' => '1.2.0', 'url' => 'https://example.test/r', 'publishedAt' => null, 'checkedAt' => 1_765_000_000]);
        $this->actingAs($this->user);
        $this->getJson('/api/system/version')->assertOk()->assertJson(['updateAvailable' => false]);

        config(['app.version' => '0.0.0-0123456789ab', 'app.channel' => 'master']);
        $this->getJson('/api/system/version')->assertOk()->assertJson(['commit' => '0123456789ab', 'channel' => 'master', 'updateAvailable' => null]);
    }

    public function test_check_dispatches_the_job(): void
    {
        Queue::fake();
        $this->actingAs($this->user);

        $this->postJson('/api/system/check')->assertStatus(202);
        Queue::assertPushed(CheckLatestReleaseJob::class);
    }

    public function test_update_needs_the_unlocked_state_and_the_password(): void
    {
        $this->actingAs($this->user);
        $this->postJson('/api/system/update', ['password' => self::PASSWORD])->assertForbidden()->assertJson(['error' => 'admin_required']);

        $this->unlock();
        $this->postJson('/api/system/update', [])->assertStatus(422);
        $this->postJson('/api/system/update', ['password' => 'fout'])->assertUnauthorized()->assertJson(['error' => 'wrong_password']);
        $this->assertDatabaseCount('update_requests', 0);
    }

    public function test_update_writes_a_pending_request_once_and_audits_it(): void
    {
        $this->unlock();

        $this->postJson('/api/system/update', ['password' => self::PASSWORD])->assertStatus(202)->assertJson(['update' => ['status' => 'pending', 'stalled' => false, 'fromVersion' => '1.2.0']]);
        $this->assertDatabaseHas('update_requests', ['status' => 'pending', 'from_version' => '1.2.0', 'requested_by' => $this->user->id]);
        $this->assertSame(1, AuditEntry::query()->where('event', 'system.update_requested')->count());

        $this->postJson('/api/system/update', ['password' => self::PASSWORD])->assertStatus(409)->assertJson(['error' => 'update_busy']);
        $this->assertDatabaseCount('update_requests', 1);
    }

    public function test_a_dead_request_does_not_block_and_an_old_pending_one_is_stalled(): void
    {
        $this->unlock();
        $this->postJson('/api/system/update', ['password' => self::PASSWORD])->assertStatus(202);

        $this->travel(6)->minutes();
        $this->getJson('/api/system/version')->assertJson(['update' => ['status' => 'pending', 'stalled' => true]]);

        $this->travel(30)->minutes();
        $this->postJson('/api/access/unlock', ['password' => self::PASSWORD])->assertOk();
        $this->postJson('/api/system/update', ['password' => self::PASSWORD])->assertStatus(202);
        $this->assertDatabaseCount('update_requests', 2);
    }

    public function test_the_outcome_written_by_the_host_is_shown(): void
    {
        $this->actingAs($this->user);
        UpdateRequest::query()->create(['status' => 'failed', 'from_version' => '1.2.0', 'message' => 'update mislukt, vorige versie draait weer', 'requested_at' => now()]);

        $this->getJson('/api/system/version')->assertJson(['update' => ['status' => 'failed', 'message' => 'update mislukt, vorige versie draait weer']]);
    }

    public function test_latest_release_is_read_from_github_and_a_failure_keeps_the_old_value(): void
    {
        Http::fake(['api.github.com/*' => Http::response(['tag_name' => 'v2.0.1', 'html_url' => 'https://github.com/x/y/releases/tag/v2.0.1', 'published_at' => '2026-12-11T05:00:00Z'])]);
        $latest = app(LatestRelease::class);

        $this->assertTrue($latest->refresh());
        $this->assertSame('2.0.1', $this->cachedVersion($latest));

        Http::fake(['api.github.com/*' => Http::response('', 500)]);
        $this->assertFalse($latest->refresh());
        $this->assertSame('2.0.1', $this->cachedVersion($latest));
    }

    private function cachedVersion(LatestRelease $latest): ?string
    {
        $cached = $latest->cached();

        return $cached === null ? null : $cached['version'];
    }

    public function test_an_unexpected_tag_is_ignored(): void
    {
        Http::fake(['api.github.com/*' => Http::response(['tag_name' => 'nightly', 'html_url' => 'https://github.com/x/y'])]);

        $this->assertFalse(app(LatestRelease::class)->refresh());
        $this->assertNull(app(LatestRelease::class)->cached());
    }
}
