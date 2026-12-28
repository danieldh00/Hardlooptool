<?php

namespace Tests\Feature\Domains\Garmin;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class GarminKeyTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::fake(fn () => Http::response('', $this->answer));
    }

    private int $answer = 503;

    private function key(): string
    {
        return str_repeat('ab', 12);
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/garmin/status')->assertUnauthorized();
        $this->postJson('/api/garmin/key', ['key' => $this->key()])->assertUnauthorized();
        $this->postJson('/api/garmin/key/remove')->assertUnauthorized();
    }

    public function test_key_is_validated(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/garmin/key', ['key' => 'kort'])->assertUnprocessable();
        $this->actingAs($user)->postJson('/api/garmin/key', ['key' => 'met spatie '.$this->key()])->assertUnprocessable();
        $this->actingAs($user)->postJson('/api/garmin/key', ['key' => $this->key(), 'expiresOn' => '2020-01-01'])->assertUnprocessable();
    }

    public function test_key_is_stored_encrypted_and_never_returned(): void
    {
        $user = User::factory()->create();
        $expires = now('Europe/Amsterdam')->addDays(30)->format('Y-m-d');
        $json = $this->actingAs($user)->postJson('/api/garmin/key', ['key' => $this->key(), 'expiresOn' => $expires])
            ->assertOk()->assertJsonPath('configured', true)->assertJsonPath('expiresOn', $expires)->assertJsonPath('daysLeft', 30)
            ->json();
        $this->assertStringNotContainsString($this->key(), json_encode($json, JSON_THROW_ON_ERROR));
        $raw = DB::table('integrations')->where('provider', 'garmin-key')->value('payload');
        $this->assertIsString($raw);
        $this->assertStringNotContainsString($this->key(), $raw);
        $this->actingAs($user)->getJson('/api/garmin/status')->assertOk()->assertJsonPath('configured', true);
    }

    public function test_remove_forgets_the_key(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/garmin/key', ['key' => $this->key()])->assertOk()->assertJsonPath('daysLeft', null);
        $this->actingAs($user)->postJson('/api/garmin/key/remove')->assertOk()->assertJsonPath('configured', false);
        $this->assertDatabaseMissing('integrations', ['provider' => 'garmin-key']);
    }

    public function test_the_log_of_the_connection_can_be_read(): void
    {
        $this->getJson('/api/integrations/log?provider=garmin')->assertUnauthorized();
        $this->actingAs(User::factory()->create())->getJson('/api/integrations/log?provider=garmin')->assertOk()->assertJsonPath('entries', []);
    }

    public function test_a_key_that_garmin_refuses_is_not_saved(): void
    {
        $user = User::factory()->create();
        // Garmin is away: the key may be right, so it is saved.
        $this->actingAs($user)->postJson('/api/garmin/key', ['key' => $this->key()])->assertOk()->assertJsonPath('lastSync', null)->assertJsonPath('lastError', null);
        $before = DB::table('integrations')->where('provider', 'garmin-key')->value('payload');
        $this->answer = 401;
        $this->postJson('/api/garmin/key', ['key' => str_repeat('cd', 12)])->assertStatus(409)->assertJsonPath('error', 'key_rejected');
        $this->assertSame($before, DB::table('integrations')->where('provider', 'garmin-key')->value('payload'));
    }

    public function test_status_tells_when_fetching_fails(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->postJson('/api/garmin/key', ['key' => $this->key()])->assertOk();
        $this->answer = 401;
        $this->postJson('/api/garmin/sync', ['days' => 1])->assertStatus(409);
        $message = $this->getJson('/api/garmin/status')->assertOk()->assertJsonPath('lastSync', null)->json('lastError.message');
        $this->assertIsString($message);
        $this->assertStringContainsString('weigert de sleutel', $message);
    }
}
