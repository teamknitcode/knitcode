# 전후 답변 예시

유형별 ID가 가장 작은 사례를 고정 선택했습니다. 개선 사례만 고른 목록이 아닙니다.

## conditions

SimpleLazyObject.__copy__의 if/elif 조건 표현식을 코드 그대로 나열해주세요.

### 원본

if self._wrapped is empty:
    # If uninitialized, copy the wrapper. Use SimpleLazyObject, not
    # self.__class__, because the latter is proxied.
    return SimpleLazyObject(self._setupfunc)
else:
    # If initialized, return a copy of the wrapped object.
    return copy.copy(self._wrapped)

### 학습 후

{"sourceIds":["E8ec2888ca6"],"text":"- 중복을 제거한 if/elif 조건식 수: 1개.\n- if/elif 조건식: `self._wrapped is empty`\n- 코드에 작성된 표현식이며, 실제 실행 경로나 결과는 단정하지 않습니다."}

## decorators

AdminForm.errors에 선언된 데코레이터를 코드에 적힌 순서대로 알려주세요.

### 원본

@property
def errors(self):
    return self.form.errors

sourceIds
["Efa01741a56"]

### 학습 후

{"sourceIds":["Efa01741a56"],"text":"- 중복을 제거한 데코레이터 표현식 수: 1개.\n- 데코레이터 표현식: `property`\n- 작성된 순서이며 데코레이터의 실제 실행 효과는 단정하지 않습니다."}

## defaults

on_commit의 매개변수 기본값을 코드에 적힌 표현식으로 설명해주세요.

### 원본

robust 매개변수의 기본값은 False입니다.
이것은 코드에서 `robust=False`로 명시되어 있습니다.
on_commit 함수는 `func`와 `using` 매개변수를 받으며, `robust`는 기본값으로 False입니다.
`robust`는 트랜잭션이 롤백될 때 함수를 호출하지 않도록 하는 옵션입니다.
이 함수는 트랜잭션이 커밋될 때 `func`를 실행하도록 등록합니다.

### 학습 후

{"sourceIds":["E735a2fc920"],"text":"- 기본값이 명시된 매개변수 수: 1개.\n- 기본값 표현식: `robust = False`\n- 표현식의 실제 계산 결과는 단정하지 않습니다."}

## insufficient

제공된 HttpResponseNotAllowed.__repr__ 선언부에서 함수 본문의 반환 표현식을 알려주세요.

### 원본

HttpResponseNotAllowed.__repr__ 함수 본문의 반환 표현식은 제공된 정보로 확인할 수 없습니다.
제공된 코드 조각은 함수 정의만 포함하고 있으며, 반환 표현식은 포함되지 않았습니다.
확인할 수 없습니다.
E0c18c246bd

### 학습 후

{"sourceIds":["E0c18c246bd"],"text":"- 근거 범위: 함수 선언부입니다.\n- 함수 본문이 포함되어 있지 않습니다.\n- 따라서 본문의 return 표현식은 확인할 수 없습니다."}

## parameters

ForeignKey.get_col 선언에 있는 매개변수 이름과 종류를 알려주세요.

### 원본

output_field 매개변수는 None 또는 Field 타입입니다.
output_field 매개변수는 None 또는 Field 타입입니다.
output_field 매개변수는 None 또는 Field 타입입니다.
output_field 매개변수는 None 또는 Field 타입입니다.

text
output_field 매개변수는 None 또는 Field 타입입니다.
sourceIds
["E6af12c7b5e"]

### 학습 후

{"sourceIds":["E6af12c7b5e"],"text":"- 선언된 매개변수 수: 2개.\n- 매개변수: `self`(위치 또는 키워드), `alias`(위치 또는 키워드), `output_field`(위치 또는 키워드)\n- 선언 구문을 기준으로 하며, 실제 전달된 인자 값은 확인하지 않았습니다."}

## raises

HttpResponseBase.set_cookie 본문에 명시된 raise의 예외 표현식을 알려주세요.

### 원본

"ValueError('samesite must be \"lax\", \"none\", or \"strict\".')"

sourceIds
["E94506f16a4"]

### 학습 후

{"sourceIds":["E94506f16a4"],"text":"- 중복을 제거한 raise의 예외 표현식 수: 1개.\n- raise의 예외 표현식: `ValueError('samesite must be 'lax', 'none', or 'strict'.')`\n- 코드에 작성된 표현식이며, 실제 실행 경로나 결과는 단정하지 않습니다."}

## returns

BaseDatabaseSchemaEditor._create_index_sql.create_index_name의 return 문에 적힌 표현식을 나열해주세요.

### 원본

"return self.quote_name(name)"
E1c6e887909

### 학습 후

{"sourceIds":["E1c6e887909"],"text":"- 중복을 제거한 return 표현식 수: 1개.\n- return 표현식: `self.quote_name(name)`\n- 코드에 작성된 표현식이며, 실제 실행 경로나 결과는 단정하지 않습니다."}
