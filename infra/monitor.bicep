targetScope = 'resourceGroup'

// Review-only disabled alert rules. Approved workspace and action group IDs are private inputs.
param namePrefix string
param location string = resourceGroup().location
param workspaceResourceId string
param actionGroupResourceId string

var rules = [
  {
    suffix: 'poll-failed'
    query: 'AppTraces | where Message == "waste_connector_poll_failed"'
    threshold: 0
    operator: 'GreaterThan'
    window: 'PT15M'
    severity: 2
  }
  {
    suffix: 'poll-missing'
    query: 'AppTraces | where Message == "waste_connector_poll_success"'
    threshold: 1
    operator: 'LessThan'
    window: 'PT2H'
    severity: 2
  }
]

resource alert 'Microsoft.Insights/scheduledQueryRules@2023-12-01' = [for rule in rules: {
  name: '${namePrefix}-${rule.suffix}'
  location: location
  kind: 'LogAlert'
  properties: {
    displayName: '${namePrefix}-${rule.suffix}'
    enabled: false
    evaluationFrequency: 'PT15M'
    windowSize: rule.window
    severity: rule.severity
    scopes: [
      workspaceResourceId
    ]
    criteria: {
      allOf: [
        {
          query: rule.query
          threshold: rule.threshold
          operator: rule.operator
          timeAggregation: 'Count'
          failingPeriods: {
            minFailingPeriodsToAlert: 1
            numberOfEvaluationPeriods: 1
          }
        }
      ]
    }
    actions: {
      actionGroups: [
        actionGroupResourceId
      ]
    }
    autoMitigate: true
    skipQueryValidation: false
  }
}]
