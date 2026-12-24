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
                'athlete' => null,
                'heightCm' => null,
                'inseamCm' => null,
                'birthYear' => null,
                'weightKg' => null,
            ]);
    }

    public function test_guest_cannot_set_the_athlete(): void
    {
        $this->putJson('/api/me/athlete', ['athlete' => 'male'])->assertUnauthorized();
    }

    public function test_athlete_is_stored_per_user(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();

        $this->actingAs($user)
            ->putJson('/api/me/athlete', ['athlete' => 'female'])
            ->assertOk()
            ->assertExactJson(['athlete' => 'female']);

        $this->getJson('/api/me')->assertOk()->assertJsonPath('athlete', 'female');
        $this->assertNull($other->refresh()->athlete);
    }

    public function test_unknown_athlete_is_rejected(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->putJson('/api/me/athlete', ['athlete' => 'robot'])->assertUnprocessable();
        $this->assertNull($user->refresh()->athlete);
    }

    public function test_guest_cannot_set_the_physique(): void
    {
        $this->putJson('/api/me/physique', ['heightCm' => 184, 'inseamCm' => null, 'birthYear' => null, 'weightKg' => null])->assertUnauthorized();
    }

    public function test_physique_is_stored_per_user_and_null_clears_it(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();
        $physique = ['heightCm' => 184, 'inseamCm' => 86, 'birthYear' => 1990, 'weightKg' => 78];

        $this->actingAs($user)->putJson('/api/me/physique', $physique)->assertOk()->assertExactJson($physique);
        $this->getJson('/api/me')->assertOk()->assertJson($physique);
        $this->assertNull($other->refresh()->height_cm);

        $this->putJson('/api/me/physique', ['heightCm' => 184, 'inseamCm' => null, 'birthYear' => null, 'weightKg' => null])->assertOk();
        $this->getJson('/api/me')->assertOk()->assertJson(['heightCm' => 184, 'inseamCm' => null, 'birthYear' => null, 'weightKg' => null]);
    }

    public function test_impossible_physique_is_rejected(): void
    {
        $user = User::factory()->create();
        $valid = ['heightCm' => 184, 'inseamCm' => 86, 'birthYear' => 1990, 'weightKg' => 78];

        $this->actingAs($user);
        foreach ([['heightCm' => 30], ['heightCm' => 'lang'], ['inseamCm' => 200], ['birthYear' => 1800], ['birthYear' => 3000], ['weightKg' => 5]] as $wrong) {
            $this->putJson('/api/me/physique', [...$valid, ...$wrong])->assertUnprocessable()->assertJsonValidationErrors(array_key_first($wrong));
        }
        $this->putJson('/api/me/physique', ['heightCm' => 184])->assertUnprocessable();
        $this->assertNull($user->refresh()->height_cm);
    }
}
