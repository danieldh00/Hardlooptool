<?php

namespace Tests\Feature\Domains\Admin;

use App\Domains\Admin\AdminToken;
use App\Domains\Audit\AuditEntry;
use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Testing\TestResponse;
use Symfony\Component\HttpFoundation\Response;

/**
 * The management of the admin API from the app: /api/access/*.
 */
final class AccessTest extends AdminTestCase
{
    private const PASSWORD = 'een-lang-beheerwachtwoord';

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->user = User::factory()->create(['password' => Hash::make('account-wachtwoord-123')]);
        // As the SPA: Sanctum only starts a session for the stateful frontend.
        $this->withHeaders(['Referer' => 'http://localhost/', 'Origin' => 'http://localhost']);
        RateLimiter::clear('admin-password');
    }

    /**
     * Sets the admin password and so also unlocks the session.
     *
     * @return TestResponse<Response>
     */
    private function setPassword(): TestResponse
    {
        return $this->postJson('/api/access/password', ['accessCode' => 'account-wachtwoord-123', 'newPassword' => self::PASSWORD]);
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/access/status')->assertUnauthorized();
        $this->getJson('/api/access/tokens')->assertUnauthorized();
    }

    public function test_status_before_a_password_exists(): void
    {
        $this->actingAs($this->user);

        $this->getJson('/api/access/status')->assertOk()->assertExactJson(['passwordSet' => false, 'unlocked' => false, 'unlockedUntil' => null]);
        $this->getJson('/api/access/tokens')->assertForbidden()->assertJson(['error' => 'admin_required']);
        $this->postJson('/api/access/unlock', ['password' => 'x'])->assertStatus(409)->assertJson(['error' => 'no_password']);
    }

    public function test_the_first_password_needs_the_account_password_and_unlocks(): void
    {
        $this->actingAs($this->user);

        $this->postJson('/api/access/password', ['accessCode' => 'fout', 'newPassword' => self::PASSWORD])->assertUnauthorized()->assertJson(['error' => 'wrong_code']);
        $this->postJson('/api/access/password', ['accessCode' => 'account-wachtwoord-123', 'newPassword' => 'kort'])->assertStatus(400)->assertJson(['error' => 'weak_password']);

        $this->setPassword()->assertOk()->assertJson(['ok' => true, 'revoked' => 0]);

        $status = $this->getJson('/api/access/status')->assertOk();
        $this->assertTrue($status->json('passwordSet'));
        $this->assertTrue($status->json('unlocked'));
        $this->assertDatabaseMissing('admin_settings', ['value' => self::PASSWORD]);
    }

    public function test_unlock_and_lock(): void
    {
        $this->actingAs($this->user);
        $this->setPassword()->assertOk();
        $this->postJson('/api/access/lock')->assertOk();
        $this->getJson('/api/access/tokens')->assertForbidden();

        $this->postJson('/api/access/unlock', ['password' => 'fout'])->assertUnauthorized()->assertJson(['error' => 'wrong_password']);
        $this->postJson('/api/access/unlock', ['password' => self::PASSWORD])->assertOk();

        $this->getJson('/api/access/tokens')->assertOk()->assertJson(['items' => [], 'env' => []]);
    }

    public function test_unlocking_expires_after_30_minutes(): void
    {
        $this->actingAs($this->user);
        $this->setPassword()->assertOk();

        $this->travel(31)->minutes();

        $this->getJson('/api/access/tokens')->assertForbidden();
    }

    public function test_tokens_are_created_rotated_and_revoked_with_the_password(): void
    {
        $this->actingAs($this->user);
        $this->setPassword()->assertOk();

        $this->postJson('/api/access/tokens', ['name' => 'Dashboard', 'scope' => 'write'])->assertStatus(422);
        $this->postJson('/api/access/tokens', ['name' => 'Dashboard', 'scope' => 'write', 'password' => 'fout'])->assertUnauthorized();
        $this->postJson('/api/access/tokens', ['name' => 'Dashboard', 'scope' => 'admin', 'password' => self::PASSWORD])->assertStatus(422);

        $created = $this->postJson('/api/access/tokens', ['name' => 'Dashboard', 'scope' => 'write', 'password' => self::PASSWORD])->assertCreated();
        $token = $created->json('token');
        $this->assertIsString($token);
        $this->assertStringStartsWith('hlt_', $token);
        $this->assertSame('write', $created->json('item.scope'));
        $this->assertSame('…'.substr($token, -4), $created->json('item.hint'));
        $this->assertIsInt($created->json('item.createdAt'));
        $this->assertNull($created->json('item.revokedAt'));
        $this->assertSame(['id', 'name', 'scope', 'hint', 'createdAt', 'revokedAt', 'rotatedTo', 'lastUsedAt', 'lastSyncAt'], array_keys((array) $created->json('item')));

        // The new token works on the admin API.
        $this->getJson('/api/admin/v1/meta', ['Authorization' => 'Bearer '.$token])->assertOk();

        $id = $created->json('item.id');
        $this->assertIsString($id);

        $rotated = $this->postJson("/api/access/tokens/{$id}/rotate", ['password' => self::PASSWORD])->assertOk();
        $new = $rotated->json('token');
        $this->assertIsString($new);
        $this->assertNotSame($token, $new);
        $this->assertSame($id, $rotated->json('previous'));
        $this->getJson('/api/admin/v1/meta', ['Authorization' => 'Bearer '.$token])->assertUnauthorized();
        $this->getJson('/api/admin/v1/meta', ['Authorization' => 'Bearer '.$new])->assertOk();
        $this->postJson("/api/access/tokens/{$id}/rotate", ['password' => self::PASSWORD])->assertStatus(400);

        $newId = $rotated->json('item.id');
        $this->assertIsString($newId);
        $revoked = $this->postJson("/api/access/tokens/{$newId}/revoke", ['password' => self::PASSWORD])->assertOk();
        $this->assertIsInt($revoked->json('item.revokedAt'));
        $this->getJson('/api/admin/v1/meta', ['Authorization' => 'Bearer '.$new])->assertNotFound();

        $list = $this->getJson('/api/access/tokens')->assertOk()->json('items');
        $this->assertIsArray($list);
        $this->assertCount(2, $list);
        $rotatedTo = null;
        foreach ($list as $item) {
            if (is_array($item) && ($item['id'] ?? null) === $id) {
                $rotatedTo = $item['rotatedTo'] ?? null;
            }
        }
        $this->assertSame($newId, $rotatedTo);
        $this->postJson('/api/access/tokens/niet-een-uuid/revoke', ['password' => self::PASSWORD])->assertNotFound();
        $this->postJson('/api/access/tokens/'.fake()->uuid().'/revoke', ['password' => self::PASSWORD])->assertNotFound()->assertJson(['error' => 'not_found']);
    }

    public function test_changing_the_password_needs_the_current_one_and_ends_other_unlocked_sessions(): void
    {
        $this->actingAs($this->user);
        $this->setPassword()->assertOk();

        $this->postJson('/api/access/password', ['password' => 'fout', 'newPassword' => 'een-nieuw-beheerwachtwoord'])->assertUnauthorized()->assertJson(['error' => 'wrong_password']);
        $this->postJson('/api/access/password', ['password' => self::PASSWORD, 'newPassword' => 'een-nieuw-beheerwachtwoord'])->assertOk();

        $this->postJson('/api/access/lock')->assertOk();
        $this->postJson('/api/access/unlock', ['password' => self::PASSWORD])->assertUnauthorized();
        $this->postJson('/api/access/unlock', ['password' => 'een-nieuw-beheerwachtwoord'])->assertOk();
    }

    public function test_a_reset_with_the_account_password_revokes_every_token(): void
    {
        $this->actingAs($this->user);
        $this->setPassword()->assertOk();
        $token = $this->postJson('/api/access/tokens', ['name' => 'A', 'scope' => 'read', 'password' => self::PASSWORD])->assertCreated()->json('token');
        $this->assertIsString($token);

        $reset = $this->postJson('/api/access/password', ['reset' => true, 'accessCode' => 'account-wachtwoord-123', 'newPassword' => 'een-nieuw-beheerwachtwoord'])->assertOk();

        $this->assertSame(1, $reset->json('revoked'));
        $this->assertSame(0, AdminToken::query()->whereNull('revoked_at')->count());
        $this->postJson('/api/access/unlock', ['password' => 'een-nieuw-beheerwachtwoord'])->assertOk();
    }

    public function test_password_attempts_share_one_limit(): void
    {
        $this->actingAs($this->user);
        $this->setPassword()->assertOk();

        for ($i = 0; $i < 9; $i++) {
            $this->postJson('/api/access/unlock', ['password' => 'fout'])->assertUnauthorized();
        }
        $this->postJson('/api/access/unlock', ['password' => self::PASSWORD])->assertStatus(429)->assertJson(['error' => 'rate_limited']);
    }

    public function test_the_audit_log_and_overview_show_what_happened_without_secrets(): void
    {
        $this->actingAs($this->user);
        $this->setPassword()->assertOk();
        $token = $this->postJson('/api/access/tokens', ['name' => 'Dashboard', 'scope' => 'write', 'password' => self::PASSWORD])->assertCreated()->json('token');
        $this->assertIsString($token);
        $this->postJson('/api/admin/v1/trainings', $this->training(), ['Authorization' => 'Bearer '.$token])->assertCreated();
        $this->getJson('/api/admin/v1/trainings', ['Authorization' => 'Bearer '.$token])->assertOk();

        $audit = $this->getJson('/api/access/audit')->assertOk();
        $actions = array_column((array) $audit->json('items'), 'action');
        $this->assertContains('password_set', $actions);
        $this->assertContains('token_created', $actions);
        $this->assertContains('api_write', $actions);
        $this->assertStringNotContainsString($token, (string) $audit->getContent());
        $this->assertStringNotContainsString(self::PASSWORD, (string) $audit->getContent());
        $this->assertSame(1, AuditEntry::query()->where('event', 'admin_access.token_created')->count());

        $overview = $this->getJson('/api/access/overview')->assertOk();
        $this->assertTrue($overview->json('enabled'));
        $this->assertSame('1.8.0', $overview->json('contractVersion'));
        $this->assertSame('api/admin/v1', $overview->json('basePath'));
        $this->assertSame(1, $overview->json('activeTokens'));
        $this->assertSame(['trainings', 'history', 'profile', 'activities', 'programs'], array_column((array) $overview->json('collections'), 'name'));
        $this->assertIsInt($overview->json('lastUsedAt'));
        $this->assertIsInt($overview->json('lastSyncAt'));
    }
}
