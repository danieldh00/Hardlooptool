<?php

namespace Tests\Feature\Domains\Account;

use App\Domains\Audit\AuditEntry;
use App\Domains\Auth\SecurityChangeMail;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

final class AccountsTest extends TestCase
{
    use RefreshDatabase;

    private const array INPUT = [
        'name' => 'Janita',
        'email' => ' Janita@Example.com ',
        'password' => 'een-lang-genoeg-wachtwoord',
        'current_password' => 'password',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('')]);
    }

    public function test_guest_gets_401(): void
    {
        $this->getJson('/api/accounts')->assertUnauthorized();
        $this->postJson('/api/accounts', self::INPUT)->assertUnauthorized();

        $this->assertSame(0, User::query()->count());
    }

    public function test_lists_the_accounts_with_only_public_fields(): void
    {
        $user = User::factory()->create(['name' => 'Daniël', 'email' => 'daniel@example.com']);

        $this->actingAs($user)->getJson('/api/accounts')->assertOk()->assertExactJson([
            'accounts' => [['id' => $user->id, 'name' => 'Daniël', 'email' => 'daniel@example.com']],
        ]);
    }

    public function test_creates_an_account_that_can_sign_in(): void
    {
        Mail::fake();
        $creator = User::factory()->create();

        $id = $this->actingAs($creator)->postJson('/api/accounts', self::INPUT)
            ->assertCreated()
            ->assertJson(['name' => 'Janita', 'email' => 'janita@example.com'])
            ->assertJsonMissingPath('password')
            ->json('id');

        $account = User::query()->where('email', 'janita@example.com')->sole();
        $this->assertSame($account->id, $id);
        $this->assertTrue(Hash::check(self::INPUT['password'], $account->password));
        // Who already had an account hears about it, the new one does not.
        Mail::assertQueuedCount(1);
        Mail::assertQueued(SecurityChangeMail::class, fn (SecurityChangeMail $mail) => $mail->hasTo($creator->email) && $mail->change === 'account toegevoegd');
        $entry = AuditEntry::query()->where('event', 'user.created')->sole();
        $this->assertSame($account->id, $entry->user_id);
        $this->assertEquals(['via' => 'app', 'created_by' => $creator->id], $entry->context);

        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->postJson('/api/auth/login', ['email' => 'Janita@example.com', 'password' => self::INPUT['password']])->assertOk();
    }

    /**
     * @param  array<string, string>  $change
     */
    #[DataProvider('invalidInput')]
    public function test_invalid_input_creates_nothing(array $change, string $field): void
    {
        $creator = User::factory()->create(['email' => 'daniel@example.com']);

        $this->actingAs($creator)->postJson('/api/accounts', [...self::INPUT, ...$change])
            ->assertUnprocessable()
            ->assertOnlyJsonValidationErrors($field);

        $this->assertSame(1, User::query()->count());
    }

    /**
     * @return array<string, array{array<string, string>, string}>
     */
    public static function invalidInput(): array
    {
        return [
            'wrong own password' => [['current_password' => 'fout'], 'current_password'],
            'address in use' => [['email' => 'Daniel@Example.com'], 'email'],
            'no valid address' => [['email' => 'janita'], 'email'],
            'short password' => [['password' => 'kort'], 'password'],
            'no name' => [['name' => ''], 'name'],
        ];
    }

    public function test_guessing_the_own_password_is_limited(): void
    {
        $this->actingAs(User::factory()->create());
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->postJson('/api/accounts', [...self::INPUT, 'current_password' => 'fout'])->assertUnprocessable();
        }

        $this->postJson('/api/accounts', self::INPUT)->assertTooManyRequests();
    }
}
