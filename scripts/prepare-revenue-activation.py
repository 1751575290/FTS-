"""Prepare reviewed revenue candidates; every output still needs server validation."""
from copy import deepcopy


def prepare(records):
    ready, held, corrections = [], [], []
    for source in records:
        record = deepcopy(source)
        values = record['values']
        if values.get('counterpartyId') == 'N/A':
            values['counterpartyId'] = None
            corrections.append({
                'sourceRef': deepcopy(record['sourceRef']),
                'field': 'counterpartyId', 'sourceValue': 'N/A', 'normalizedValue': None,
                'reason': '源表非必填客商编码 N/A 按缺失处理；不建立虚构客商；完整原值保留在来源证据。',
            })
            record['normalizationRuleVersion'] += '+optional-counterparty-na-v1'
        company = values.get('companyId')
        (ready if company is not None and str(company).strip() else held).append(record)
    return ready, held, corrections
