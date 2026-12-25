<?php

namespace Tests\Feature\Domains\Garmin;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class GarminKeyTest extends TestCase
{
    use RefreshDatabase;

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
}
