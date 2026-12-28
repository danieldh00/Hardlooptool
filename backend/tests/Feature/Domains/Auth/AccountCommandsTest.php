<?php

namespace Tests\Feature\Domains\Auth;

use App\Domains\Audit\AuditEntry;
use App\Domains\Auth\SecurityChangeMail;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Testing\PendingCommand;
use Tests\TestCase;

/**
 * auth:reset-password and auth:delete-user: the way out on the server for a forgotten password or a wrong account.
 */
final class AccountCommandsTest extends TestCase
{
    use RefreshDatabase;

    private const string PASSWORD = 'een-lang-genoeg-wachtwoord';

    protected function setUp(): void
    {
        parent::setUp();
        // Production uses the database driver (ops/compose.yaml); phpunit.xml defaults to array.
        config(['session.driver' => 'database']);
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('')]);
        Mail::fake();
    }

    public function test_reset_sets_the_password_and_signs_out_everywhere(): void
    {
        $user = User::factory()->create(['email' => 'loper@example.com']);
        $this->insertSession($user->id);

        $this->reset('Loper@Example.com', self::PASSWORD)->assertSuccessful()->run();

        $fresh = User::query()->findOrFail($user->id);
        $this->assertTrue(Hash::check(self::PASSWORD, $fresh->password));
        $this->assertSame('', (string) $fresh->getRememberToken());
        $this->assertFalse(DB::table('sessions')->where('user_id', $user->id)->exists());
        $this->assertTrue(AuditEntry::query()->where('event', 'auth.password_reset')->where('user_id', $user->id)->exists());
        Mail::assertQueued(SecurityChangeMail::class, fn (SecurityChangeMail $mail) => $mail->hasTo('loper@example.com'));
    }

    public function test_reset_refuses_a_short_password_and_changes_nothing(): void
    {
        $user = User::factory()->create(['email' => 'loper@example.com']);
        $this->insertSession($user->id);

        $this->reset('loper@example.com', 'kort')->assertFailed()->run();

        $this->assertTrue(Hash::check('password', (string) $user->fresh()?->password));
        $this->assertTrue(DB::table('sessions')->where('user_id', $user->id)->exists());
    }

    public function test_unknown_account_or_other_session_driver_fails(): void
    {
        $this->command('auth:reset-password', ['email' => 'niemand@example.com'])->assertFailed()->run();
        $this->command('auth:delete-user', ['email' => 'niemand@example.com'])->assertFailed()->run();

        User::factory()->count(2)->create();
        $email = User::query()->firstOrFail()->email;
        config(['session.driver' => 'file']);
        $this->command('auth:reset-password', ['email' => $email])->assertFailed()->run();
        $this->command('auth:delete-user', ['email' => $email, '--force' => true])->assertFailed()->run();
        $this->assertSame(2, User::query()->count());
    }

    public function test_delete_removes_the_account_and_its_sessions_after_a_yes(): void
    {
        $keep = User::factory()->create();
        $wrong = User::factory()->create(['email' => 'typfout@example.com']);
        $this->insertSession($wrong->id);

        $this->command('auth:delete-user', ['email' => 'typfout@example.com'])->expectsConfirmation('Account typfout@example.com verwijderen?', 'no')->assertFailed()->run();
        $this->assertSame(2, User::query()->count());

        $this->command('auth:delete-user', ['email' => 'Typfout@example.com'])->expectsConfirmation('Account typfout@example.com verwijderen?', 'yes')->assertSuccessful()->run();
        $this->assertSame([$keep->id], User::query()->pluck('id')->all());
        $this->assertFalse(DB::table('sessions')->where('user_id', $wrong->id)->exists());
        $this->assertTrue(AuditEntry::query()->where('event', 'user.deleted')->where('user_id', $wrong->id)->exists());
    }

    public function test_delete_refuses_the_only_account_and_one_with_own_workouts(): void
    {
        $user = User::factory()->create(['email' => 'loper@example.com']);
        $this->command('auth:delete-user', ['email' => 'loper@example.com', '--force' => true])->expectsOutputToContain('enige account')->assertFailed()->run();

        User::factory()->create();
        DB::table('person_workouts')->insert([
            'id' => Str::uuid7()->toString(), 'user_id' => $user->id, 'sport' => 'run', 'started_at' => now(), 'ended_at' => now(),
            'avg_hr' => 140, 'max_hr' => 160, 'streams' => '{}', 'received_at' => now(),
        ]);
        $this->command('auth:delete-user', ['email' => 'loper@example.com', '--force' => true])->expectsOutputToContain('eigen trainingen')->assertFailed()->run();

        $this->assertSame(2, User::query()->count());
        $this->assertSame(1, DB::table('person_workouts')->count());
    }

    private function reset(string $email, string $password): PendingCommand
    {
        return $this->command('auth:reset-password', ['email' => $email])
            ->expectsQuestion('Wachtwoord (min. 12 tekens)', $password)
            ->expectsQuestion('Herhaal het wachtwoord', $password);
    }

    /** @param  array<string, string|bool>  $arguments */
    private function command(string $name, array $arguments): PendingCommand
    {
        $command = $this->artisan($name, $arguments);
        $this->assertInstanceOf(PendingCommand::class, $command);

        return $command;
    }

    private function insertSession(string $userId): void
    {
        DB::table('sessions')->insert(['id' => Str::random(40), 'user_id' => $userId, 'payload' => '', 'last_activity' => time()]);
    }
}
