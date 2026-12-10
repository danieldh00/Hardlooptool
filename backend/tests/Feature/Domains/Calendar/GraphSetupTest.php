<?php

namespace Tests\Feature\Domains\Calendar;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class GraphSetupTest extends TestCase
{
    use RefreshDatabase;

    public function test_guest_gets_401_and_a_bad_mailbox_is_rejected(): void
    {
        $this->postJson('/api/agenda/setup', ['mailbox' => 'a@example.test'])->assertUnauthorized();
        $this->actingAs(User::factory()->create())->postJson('/api/agenda/setup', ['mailbox' => 'geen-adres'])->assertUnprocessable();
    }

    public function test_device_code_flow_creates_the_app_and_stores_the_settings_without_the_admin_token(): void
    {
        Cache::flush();
        Http::fake(function (Request $request) {
            $url = $request->url();
            $get = $request->method() === 'GET';

            return match (true) {
                str_ends_with($url, '/devicecode') => Http::response(['device_code' => 'dc', 'user_code' => 'ABCD-1234', 'verification_uri' => 'https://microsoft.com/devicelogin', 'expires_in' => 900, 'interval' => 5]),
                str_ends_with($url, '/token') && str_contains($request->body(), 'device_code') => Http::response(['access_token' => 'admin-token']),
                str_contains($url, '/organization') => Http::response(['value' => [['id' => '11111111-2222-3333-4444-555555555555', 'displayName' => 'Voorbeeld BV']]]),
                $get && str_contains($url, '/servicePrincipals') && str_contains($url, '00000003') => Http::response(['value' => [['id' => 'graph-sp', 'appRoles' => [['id' => 'role-1', 'value' => 'Calendars.ReadWrite', 'allowedMemberTypes' => ['Application']]]]]]),
                $get && str_contains($url, '/applications') => Http::response(['value' => []]),
                $request->method() === 'POST' && str_ends_with($url, '/applications') => Http::response(['id' => 'obj-1', 'appId' => '99999999-8888-7777-6666-555555555555'], 201),
                $get && str_contains($url, '/servicePrincipals') => Http::response(['value' => []]),
                $request->method() === 'POST' && str_ends_with($url, '/servicePrincipals') => Http::response(['id' => 'app-sp'], 201),
                str_contains($url, '/appRoleAssignedTo') => Http::response(['id' => 'assignment'], 201),
                str_contains($url, '/addPassword') => Http::response(['secretText' => 'nieuw-geheim']),
                default => Http::response([], 500),
            };
        });
        $user = User::factory()->create();

        $start = $this->actingAs($user)->postJson('/api/agenda/setup', ['mailbox' => 'Agenda@Example.test'])->assertOk()->assertJsonPath('userCode', 'ABCD-1234');
        $id = $start->json('id');
        $this->assertIsString($id);

        $this->actingAs($user)->postJson("/api/agenda/setup/{$id}/poll")->assertOk()->assertJsonPath('status', 'done')->assertJsonPath('organization', 'Voorbeeld BV')->assertJsonPath('mailbox', 'agenda@example.test');

        $raw = DB::table('integrations')->where('provider', 'graph-config')->value('payload');
        $this->assertIsString($raw);
        $this->assertStringNotContainsString('nieuw-geheim', $raw);
        $this->actingAs($user)->getJson('/api/agenda/status')->assertJsonPath('configured', true)->assertJsonPath('mailbox', 'agenda@example.test');
        $this->assertNull(DB::table('cache')->where('value', 'like', '%admin-token%')->first());
    }

    public function test_an_unknown_session_is_expired(): void
    {
        $this->actingAs(User::factory()->create())->postJson('/api/agenda/setup/'.str_repeat('a', 32).'/poll')->assertOk()->assertJsonPath('status', 'expired');
    }
}
