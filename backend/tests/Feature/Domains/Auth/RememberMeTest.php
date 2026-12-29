<?php

namespace Tests\Feature\Domains\Auth;

use App\Domains\Audit\AuditEntry;
use App\Models\User;
use Illuminate\Auth\SessionGuard;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cookie as CookieJar;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\Response;
use Tests\TestCase;

/**
 * "Ingelogd blijven" (ADR 0005): a remember cookie of 90 days (configurable), and withdrawable.
 */
final class RememberMeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // As the SPA: Sanctum only starts the session (and so reads the remember cookie) for the stateful frontend.
        $this->withHeaders(['Referer' => 'http://localhost/', 'Origin' => 'http://localhost']);
        // JSON test requests only send cookies with credentials, like fetch() with credentials: 'include'.
        $this->withCredentials();
    }

    public function test_remember_sets_a_cookie_of_ninety_days(): void
    {
        $user = User::factory()->create();

        $cookie = $this->rememberCookie($this->signIn($user, remember: true));

        $this->assertNotNull($cookie);
        $days = ($cookie->getExpiresTime() - time()) / 86400;
        $this->assertEqualsWithDelta(90, $days, 0.1);
        // Same flags as the session cookie: secure (in production), httpOnly, SameSite=Strict.
        $this->assertSame((bool) config('session.secure'), $cookie->isSecure());
        $this->assertTrue($cookie->isHttpOnly());
        $this->assertSame('strict', $cookie->getSameSite());
        $this->assertTrue(AuditEntry::query()->where('event', 'auth.login')->where('context->remember', true)->exists());
    }

    public function test_without_the_choice_there_is_no_remember_cookie(): void
    {
        $user = User::factory()->create();

        $this->assertNull($this->rememberCookie($this->signIn($user, remember: false)));
    }

    public function test_the_cookie_signs_in_a_new_browser_session_without_a_code(): void
    {
        $user = User::factory()->create();
        $cookie = $this->rememberCookie($this->signIn($user, remember: true));
        $this->assertNotNull($cookie);

        $this->startNewBrowserSession();
        $this->withUnencryptedCookie($cookie->getName(), (string) $cookie->getValue())
            ->getJson('/api/me')
            ->assertOk()
            ->assertJsonPath('id', $user->id);
    }

    public function test_ending_other_sessions_withdraws_every_remember_cookie(): void
    {
        config(['session.driver' => 'database']);
        $user = User::factory()->create();
        $cookie = $this->rememberCookie($this->signIn($user, remember: true));
        $this->assertNotNull($cookie);

        $this->postJson('/api/account/sessions/end-others')->assertOk();
        $this->assertTrue(AuditEntry::query()->where('event', 'auth.other_sessions_ended')->where('user_id', $user->id)->exists());

        $this->startNewBrowserSession();
        $this->withUnencryptedCookie($cookie->getName(), (string) $cookie->getValue())
            ->getJson('/api/me')
            ->assertUnauthorized();
    }

    public function test_the_device_that_ends_the_others_stays_remembered(): void
    {
        config(['session.driver' => 'database']);
        $user = User::factory()->create();
        $old = $this->rememberCookie($this->signIn($user, remember: true));
        $this->assertNotNull($old);
        // As on a phone picked up later: only the cookie is left.
        $this->startNewBrowserSession();
        $this->withUnencryptedCookie($old->getName(), (string) $old->getValue());

        $this->assertStaysRemembered($user, $old, $this->postJson('/api/account/sessions/end-others')->assertOk());
    }

    public function test_the_device_that_changes_the_password_stays_remembered(): void
    {
        Http::fake(['api.pwnedpasswords.com/*' => Http::response('')]);
        $user = User::factory()->create();
        $old = $this->rememberCookie($this->signIn($user, remember: true));
        $this->assertNotNull($old);
        CookieJar::flushQueuedCookies();
        $this->withUnencryptedCookie($old->getName(), (string) $old->getValue());

        $this->assertStaysRemembered($user, $old, $this->putJson('/api/auth/user/password', [
            'current_password' => 'password',
            'password' => 'een-lang-nieuw-wachtwoord',
            'password_confirmation' => 'een-lang-nieuw-wachtwoord',
        ])->assertOk());
    }

    public function test_a_device_without_a_valid_cookie_does_not_become_remembered(): void
    {
        config(['session.driver' => 'database']);
        $user = User::factory()->create();
        $cookie = $this->rememberCookie($this->signIn($user, remember: true));
        $this->assertNotNull($cookie);
        $user->forceFill(['remember_token' => Str::random(60)])->save();

        CookieJar::flushQueuedCookies();
        $this->app['auth']->forgetGuards();
        $this->withUnencryptedCookie($cookie->getName(), (string) $cookie->getValue());
        $this->assertNull($this->rememberCookie($this->postJson('/api/account/sessions/end-others')->assertOk()));
    }

    public function test_ending_other_sessions_keeps_the_own_session_and_those_of_others(): void
    {
        config(['session.driver' => 'database']);
        $user = User::factory()->create();
        $other = User::factory()->create();
        $ownSession = Str::random(40);
        $this->insertSession($ownSession, $user->id);
        $this->insertSession(Str::random(40), $user->id);
        $this->insertSession(Str::random(40), $user->id);
        $othersSession = Str::random(40);
        $this->insertSession($othersSession, $other->id);

        $this->actingAs($user)
            ->withCookie(config()->string('session.cookie'), $ownSession)
            ->postJson('/api/account/sessions/end-others')
            ->assertOk()
            ->assertJsonPath('ended_sessions', 2);

        $this->assertSame([$ownSession], DB::table('sessions')->where('user_id', $user->id)->pluck('id')->all());
        $this->assertTrue(DB::table('sessions')->where('id', $othersSession)->exists());
    }

    public function test_without_database_sessions_nothing_is_changed_and_it_says_so(): void
    {
        $user = User::factory()->create();
        $token = $user->getRememberToken();

        $this->actingAs($user)->postJson('/api/account/sessions/end-others')->assertStatus(503);

        $this->assertSame($token, $user->fresh()?->getRememberToken());
    }

    public function test_a_password_change_withdraws_the_remember_cookie(): void
    {
        $user = User::factory()->create();
        $cookie = $this->rememberCookie($this->signIn($user, remember: true));
        $this->assertNotNull($cookie);

        $user->forceFill(['password' => Hash::make('een-heel-nieuw-wachtwoord')])->save();

        $this->startNewBrowserSession();
        $this->withUnencryptedCookie($cookie->getName(), (string) $cookie->getValue())
            ->getJson('/api/me')
            ->assertUnauthorized();
    }

    public function test_signing_out_withdraws_the_remember_cookie(): void
    {
        $user = User::factory()->create();
        $cookie = $this->rememberCookie($this->signIn($user, remember: true));
        $this->assertNotNull($cookie);

        $this->postJson('/api/auth/logout')->assertNoContent();

        $this->startNewBrowserSession();
        $this->withUnencryptedCookie($cookie->getName(), (string) $cookie->getValue())
            ->getJson('/api/me')
            ->assertUnauthorized();
    }

    public function test_ending_other_sessions_needs_a_signed_in_user(): void
    {
        $this->postJson('/api/account/sessions/end-others')->assertUnauthorized();
    }

    /** @param  TestResponse<Response>  $response */
    private function assertStaysRemembered(User $user, Cookie $old, TestResponse $response): void
    {
        $new = $this->rememberCookie($response);
        $this->assertNotNull($new);
        $this->assertEqualsWithDelta(90, ($new->getExpiresTime() - time()) / 86400, 0.1);
        $this->assertTrue($new->isHttpOnly());
        $this->assertSame('strict', $new->getSameSite());

        $this->startNewBrowserSession();
        $this->withUnencryptedCookie($new->getName(), (string) $new->getValue())->getJson('/api/me')->assertOk()->assertJsonPath('id', $user->id);
        $this->startNewBrowserSession();
        $this->withUnencryptedCookie($old->getName(), (string) $old->getValue())->getJson('/api/me')->assertUnauthorized();
    }

    /** @return TestResponse<Response> */
    private function signIn(User $user, bool $remember): TestResponse
    {
        $response = $this->postJson('/api/auth/login', ['email' => $user->email, 'password' => 'password', 'remember' => $remember])
            ->assertOk();
        $this->assertAuthenticatedAs($user);

        return $response;
    }

    /** @param  TestResponse<Response>  $response */
    private function rememberCookie(TestResponse $response): ?Cookie
    {
        $guard = Auth::guard('web');
        $this->assertInstanceOf(SessionGuard::class, $guard);

        return $response->getCookie($guard->getRecallerName(), decrypt: false);
    }

    private function insertSession(string $id, string $userId): void
    {
        DB::table('sessions')->insert([
            'id' => $id, 'user_id' => $userId, 'ip_address' => '127.0.0.1', 'user_agent' => 'test',
            'payload' => '', 'last_activity' => time(),
        ]);
    }

    /** As if the browser was closed and the session expired: only the cookies remain. */
    private function startNewBrowserSession(): void
    {
        if (config('session.driver') === 'database') {
            DB::table('sessions')->delete();
        }
        // The application lives on between two requests of a test, and with it the cookies queued by the previous one.
        CookieJar::flushQueuedCookies();
        $this->flushSession();
        $this->app['auth']->forgetGuards();
    }
}
