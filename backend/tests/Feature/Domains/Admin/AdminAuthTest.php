<?php

namespace Tests\Feature\Domains\Admin;

use App\Domains\Admin\AdminToken;
use App\Domains\Audit\AuditEntry;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\RateLimiter;

final class AdminAuthTest extends AdminTestCase
{
    public function test_api_does_not_exist_without_any_token(): void
    {
        $this->getJson('/api/admin/v1/meta')->assertNotFound()->assertJson(['error' => 'not_found']);
        $this->getJson('/api/admin/v1/trainings', $this->bearer('hlt_'.str_repeat('a', 43)))->assertNotFound();
    }

    public function test_missing_or_wrong_token_is_401(): void
    {
        $this->token();

        $this->getJson('/api/admin/v1/meta')->assertUnauthorized()->assertJson(['error' => 'unauthorized']);
        $this->getJson('/api/admin/v1/meta', $this->bearer('hlt_'.str_repeat('a', 43)))->assertUnauthorized();
        $this->getJson('/api/admin/v1/meta', $this->bearer('short'))->assertUnauthorized();
        $this->getJson('/api/admin/v1/meta', ['Authorization' => 'Basic abc'])->assertUnauthorized();
    }

    public function test_a_signed_in_session_does_not_count(): void
    {
        $this->token();
        $this->actingAs(User::factory()->create());

        $this->getJson('/api/admin/v1/meta')->assertUnauthorized();
    }

    public function test_read_token_reads_but_cannot_write(): void
    {
        $read = $this->token('read');

        $this->getJson('/api/admin/v1/trainings', $this->bearer($read))->assertOk();
        $this->postJson('/api/admin/v1/trainings', $this->training(), $this->bearer($read))->assertForbidden()->assertJson(['error' => 'forbidden']);
    }

    public function test_revoked_token_stops_working(): void
    {
        $this->token('write', 'Blijft');
        $token = $this->token('read', 'Weg');
        $this->getJson('/api/admin/v1/meta', $this->bearer($token))->assertOk();

        AdminToken::query()->where('name', 'Weg')->update(['revoked_at' => Carbon::now()]);

        $this->getJson('/api/admin/v1/meta', $this->bearer($token))->assertUnauthorized();
    }

    public function test_only_the_hash_of_a_token_is_stored(): void
    {
        $token = $this->token();

        $this->assertMatchesRegularExpression('/^hlt_[A-Za-z0-9_-]{43}$/', $token);
        $row = AdminToken::query()->firstOrFail();
        $this->assertSame(hash('sha256', $token), $row->token_hash);
        $this->assertSame(substr($token, -4), $row->hint);
    }

    public function test_tokens_from_the_server_configuration_work_as_fallback(): void
    {
        config(['admin.token_read' => str_repeat('r', 32), 'admin.token_write' => str_repeat('w', 40)]);

        $this->getJson('/api/admin/v1/meta', $this->bearer(str_repeat('r', 32)))->assertOk();
        $this->postJson('/api/admin/v1/trainings', $this->training(), $this->bearer(str_repeat('r', 32)))->assertForbidden();
        $this->postJson('/api/admin/v1/trainings', $this->training(), $this->bearer(str_repeat('w', 40)))->assertCreated();
    }

    public function test_environment_token_shorter_than_32_characters_is_ignored(): void
    {
        config(['admin.token_read' => 'te-kort', 'admin.token_write' => '']);

        $this->getJson('/api/admin/v1/meta', $this->bearer('te-kort'))->assertNotFound();
    }

    public function test_request_id_is_echoed_or_generated_and_responses_are_not_cached(): void
    {
        $token = $this->token();

        $given = $this->getJson('/api/admin/v1/meta', $this->bearer($token) + ['X-Request-Id' => 'abc-123']);
        $this->assertSame('abc-123', $given->headers->get('X-Request-Id'));
        $this->assertStringContainsString('no-store', (string) $given->headers->get('Cache-Control'));

        $bad = $this->getJson('/api/admin/v1/meta', $this->bearer($token) + ['X-Request-Id' => 'bad id!']);
        $this->assertNotSame('bad id!', $bad->headers->get('X-Request-Id'));
        $this->assertNotEmpty($bad->headers->get('X-Request-Id'));
    }

    public function test_use_is_recorded_and_list_requests_count_as_sync(): void
    {
        $token = $this->token();

        $this->getJson('/api/admin/v1/meta', $this->bearer($token))->assertOk();
        $row = AdminToken::query()->firstOrFail();
        $this->assertNotNull($row->last_used_at);
        $this->assertNull($row->last_sync_at);

        $this->getJson('/api/admin/v1/trainings', $this->bearer($token))->assertOk();
        $this->assertNotNull(AdminToken::query()->firstOrFail()->last_sync_at);
    }

    public function test_writes_are_audited_without_content_or_token(): void
    {
        $token = $this->token('write', 'Mijn dashboard');

        $created = $this->postJson('/api/admin/v1/trainings', $this->training('Geheim'), $this->bearer($token))->assertCreated();
        $this->getJson('/api/admin/v1/trainings', $this->bearer($token))->assertOk();

        $entries = AuditEntry::query()->where('event', 'admin_api.write')->get();
        $this->assertCount(1, $entries);
        $context = $entries[0]->context;
        $this->assertIsArray($context);
        $this->assertSame('Mijn dashboard', $context['token']);
        $this->assertSame('POST', $context['method']);
        $this->assertSame('trainings', $context['collection']);
        $this->assertSame($created->json('id'), $context['id']);
        $this->assertSame(201, $context['status']);
        $this->assertStringNotContainsString($token, (string) json_encode($context));
        $this->assertStringNotContainsString('Geheim', (string) json_encode($context));
    }

    public function test_failed_attempts_share_one_limit_and_then_get_429(): void
    {
        config(['admin.limits.fail' => 3]);
        RateLimiter::clear('admin-api:unauthorized');
        $this->token();

        for ($i = 0; $i < 3; $i++) {
            $this->getJson('/api/admin/v1/meta', $this->bearer('nope'))->assertUnauthorized();
        }
        $this->getJson('/api/admin/v1/meta', $this->bearer('nope'))->assertStatus(429)->assertJson(['error' => 'rate_limited']);
    }

    public function test_reads_are_limited_per_scope(): void
    {
        config(['admin.limits.read' => 2]);
        RateLimiter::clear('admin-api:read:read');
        $token = $this->token('read');

        $this->getJson('/api/admin/v1/meta', $this->bearer($token))->assertOk();
        $this->getJson('/api/admin/v1/meta', $this->bearer($token))->assertOk();
        $this->getJson('/api/admin/v1/meta', $this->bearer($token))->assertStatus(429);
    }

    public function test_unknown_paths_and_methods(): void
    {
        $token = $this->token();

        $this->getJson('/api/admin/v1/nope', $this->bearer($token))->assertNotFound()->assertJson(['error' => 'not_found']);
        $this->getJson('/api/admin/v1/trainings/a/b', $this->bearer($token))->assertNotFound();
        $this->putJson('/api/admin/v1/activities/strava-1', [], $this->bearer($token))->assertStatus(405)->assertHeader('Allow', 'GET');
        $this->postJson('/api/admin/v1/profile', [], $this->bearer($token))->assertStatus(405)->assertHeader('Allow', 'GET');
        $this->deleteJson('/api/admin/v1/profile/athlete', [], $this->bearer($token) + ['If-Match' => '1'])->assertStatus(405)->assertHeader('Allow', 'GET, PUT');
        $this->deleteJson('/api/admin/v1/trainings', [], $this->bearer($token))->assertStatus(405)->assertHeader('Allow', 'GET, POST');
    }
}
