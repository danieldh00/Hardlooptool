<?php

namespace App\Domains\People;

use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;

/**
 * PUT /api/people/feed/person: what is needed to draw and judge the workouts of the other account this feed delivers to. Both
 * fields are always sent; null clears a field.
 */
final class UpdateReceiverRequest extends FormRequest
{
    /** Only for the person the own feed delivers to. */
    public function authorize(PersonFeeds $feeds): bool
    {
        $user = $this->user();

        return $user instanceof User && $feeds->other($user->id) !== null;
    }

    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        $youngest = (int) now()->format('Y') - 5;

        return [
            'athlete' => ['present', 'nullable', 'string', 'in:male,female'],
            'birthYear' => ['present', 'nullable', 'integer', "between:1920,{$youngest}"],
        ];
    }
}
