<?php

namespace App\Domains\Admin\Access;

use Illuminate\Foundation\Http\FormRequest;

/**
 * A request that is confirmed with the admin password (unlock, rotate, revoke).
 */
final class AccessConfirmRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return ['password' => ['required', 'string', 'max:1000']];
    }
}
