<?php

namespace Tests\Feature\Domains\Account;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class MeTest extends TestCase
{
    use RefreshDatabase;

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/me')->assertUnauthorized();
    }

    public function test_signed_in_user_gets_only_public_fields(): void
    {
        $user = User::factory()->create(['name' => 'Daniël', 'email' => 'daniel@example.com']);

        $this->actingAs($user)
            ->getJson('/api/me')
            ->assertOk()
            ->assertExactJson([
                'id' => $user->id,
                'name' => 'Daniël',
                'email' => 'daniel@example.com',
            ]);
    }
}
