# 데코레이터 하락 사례 점검

저장된 Django 질문 29건과 원문 코드를 대조했습니다. 기준 표현식 30개 중 원본은 29개, 학습 후는 27개를 포함했습니다. 순감소는 2개지만 실제 하락 사례는 3건이고, 원본의 이스케이프 문제 1건이 학습 후 인식돼 일부 상쇄됐습니다.

| 함수 | 학습 후 문제 | 판정 |
|---|---|---|
| escapejs_filter | 2개 중 register.filter("escapejs") 누락 | 실제 누락 |
| _wrapped_sync_view | wraps(view_func) 대신 함수 이름 답변 | 실제 잘못된 표현식 |
| yesno | register.filter(is_safe=False) 대신 인자만 답변 | 실제 불완전한 표현식 |

이 세 사례는 문장 스타일만 달라져 발생한 채점 누락으로 설명되지 않습니다. 데코레이터 표현식을 잘못 옮겼습니다. 단, _wrapped_sync_view의 원본 답변도 근거에 없는 데코레이터를 추가로 제시했으므로 원본의 표현식 포함률이 높다는 것과 원본 답변 전체가 정확하다는 것은 다릅니다.

판정은 저장된 코드·답변을 대조한 assistant 분석이며 독립적인 사람 검수는 아닙니다. 전체 29건의 기준 표현식·원문·양쪽 답변은 [decorator_audit.json](decorator_audit.json)에 있습니다.

## escapejs_filter

출처: `django/template/defaultfilters.py` · 커밋 `fe7b7dc8b47937e6e4e7979a8b2ec1ba0fa122b2`

기준 표현식: `register.filter('escapejs')`, `stringfilter`

```python
django/template/defaultfilters.py:78–82
@register.filter("escapejs")
@stringfilter
def escapejs_filter(value):
    """Hex encode characters for use in JavaScript strings."""
    return escapejs(value)
```

원본 답변:
```text
@register.filter("escapejs")
@stringfilter

sourceIds: ["E3d3083df5c"]
```

학습 후 답변:
```text
{"sourceIds":["E3d3083df5c"],"text":"- 중복을 제거한 데코레이터 표현식 수: 1개.\n- 데코레이터 표현식: `stringfilter`\n- 작성된 순서이며 데코레이터의 실제 실행 효과는 단정하지 않습니다."}
```

데코레이터 2개 중 register.filter("escapejs") 누락

## _make_csp_decorator.decorator._wrapped_sync_view

출처: `django/views/decorators/csp.py` · 커밋 `fe7b7dc8b47937e6e4e7979a8b2ec1ba0fa122b2`

기준 표현식: `wraps(view_func)`

```python
django/views/decorators/csp.py:22–26
@wraps(view_func)
def _wrapped_sync_view(request, *args, **kwargs):
    response = view_func(request, *args, **kwargs)
    setattr(response, config_attr_name, config_attr_value)
    return response
```

원본 답변:
```text
django/views/decorators/csp.py 파일의 _wrapped_sync_view 함수에 데코레이터가 적용되어 있습니다.
@wraps(view_func)
@_make_csp_decorator.decorator
text
E7757c91026
```

학습 후 답변:
```text
{"sourceIds":["E7757c91026"],"text":"- 중복을 제거한 데코레이터 표현식 수: 1개.\n- 데코레이터 표현식: `_wrapped_sync_view`\n- 작성된 순서이며 데코레이터의 실제 실행 효과는 단정하지 않습니다."}
```

wraps(view_func) 대신 함수 이름 _wrapped_sync_view를 데코레이터라고 답함. 원본에도 별도의 추가 데코레이터 추정 오류가 있어, 원본 답변 전체가 정답이라는 뜻은 아님.

## yesno

출처: `django/template/defaultfilters.py` · 커밋 `fe7b7dc8b47937e6e4e7979a8b2ec1ba0fa122b2`

기준 표현식: `register.filter(is_safe=False)`

```python
django/template/defaultfilters.py:861–892
@register.filter(is_safe=False)
def yesno(value, arg=None):
    """
    Given a string mapping values for true, false, and (optionally) None,
    return one of those strings according to the value:

    ==========  ======================  ==================================
    Value       Argument                Outputs
    ==========  ======================  ==================================
    ``True``    ``"yeah,no,maybe"``     ``yeah``
    ``False``   ``"yeah,no,maybe"``     ``no``
    ``None``    ``"yeah,no,maybe"``     ``maybe``
    ``None``    ``"yeah,no"``           ``"no"`` (converts None to False
                                        if no mapping for None is given.
    ==========  ======================  ==================================
    """
    if arg is None:
        # Translators: Please do not add spaces around commas.
        arg = gettext("yes,no,maybe")
    bits = arg.split(",")
    if len(bits) < 2:
        return value  # Invalid arg.
    try:
        yes, no, maybe = bits
    except ValueError:
        # Unpack list of wrong size (no "maybe" value provided).
        yes, no, maybe = bits[0], bits[1], bits[1]
    if value is None:
        return maybe
    if value:
        return yes
    return no
```

원본 답변:
```text
`@register.filter(is_safe=False)`
E73f605ee39
```

학습 후 답변:
```text
{"sourceIds":["E73f605ee39"],"text":"- 중복을 제거한 데코레이터 표현식 수: 1개.\n- 데코레이터 표현식: `is_safe=False`\n- 작성된 순서이며 데코레이터의 실제 실행 효과는 단정하지 않습니다."}
```

register.filter(is_safe=False) 호출 전체 대신 is_safe=False 인자만 답함

## SetPasswordMixin.validate_passwords

출처: `django/contrib/auth/forms.py` · 커밋 `fe7b7dc8b47937e6e4e7979a8b2ec1ba0fa122b2`

기준 표현식: `sensitive_variables('password1', 'password2')`

```python
django/contrib/auth/forms.py:106–120
@sensitive_variables("password1", "password2")
def validate_passwords(
    self,
    password1_field_name="password1",
    password2_field_name="password2",
):
    password1 = self.cleaned_data.get(password1_field_name)
    password2 = self.cleaned_data.get(password2_field_name)

    if password1 and password2 and password1 != password2:
        error = ValidationError(
            self.error_messages["password_mismatch"],
            code="password_mismatch",
        )
        self.add_error(password2_field_name, error)
```

원본 답변:
```text
@sensitive_variables(\"password1\", \"password2\")
```

학습 후 답변:
```text
{"sourceIds":["E0a74813b2f"],"text":"- 중복을 제거한 데코레이터 표현식 수: 1개.\n- 데코레이터 표현식: `sensitive_variables(\"password1\", \"password2\")`\n- 작성된 순서이며 데코레이터의 실제 실행 효과는 단정하지 않습니다."}
```

원본이 따옴표를 과도하게 이스케이프해 파싱 실패. 정답 내용의 개념적 누락으로 단정하지 않음
