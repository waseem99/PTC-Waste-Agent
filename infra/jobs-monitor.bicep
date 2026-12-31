targetScope = 'resourceGroup'

// Azure Monitor diagnostic destination, resource-specific console logs.
// Enable only after confirming workspace routing and exercising test alerts.
param namePrefix string
param workspaceResourceId string
param actionGroupResourceId string
param location string = resourceGroup().location

var checks = [
  { feed: 'quality', window: 'PT30M' }
  { feed: 'waste', window: 'PT2H' }
]
var grouped = [for f in checks: [
  {
    feed: f.feed
    name: '${namePrefix}-${f.feed}-worker-health'
    filter: 'where tostring(m.status) == "failed" or toint(m.busy) > 0 or tobool(m.fresh) == false or toint(m.peak_rss_kib) > 1468006 or toint(m.duration_ms) > ${f.feed == 'quality' ? 300000 : 480000}'
    operator: 'GreaterThan'
    threshold: 0
    window: 'PT15M'
  }
  {
    feed: f.feed
    name: '${namePrefix}-${f.feed}-worker-missing'
    filter: 'where tostring(m.status) == "success"'
    operator: 'LessThan'
    threshold: 1
    window: f.window
  }
]]
var rules = flatten(grouped)
resource alarms 'Microsoft.Insights/scheduledQueryRules@2023-12-01' = [for rule in rules: {
  name: rule.name
  location: location
  kind: 'LogAlert'
  properties: {
    enabled: false
    evaluationFrequency: 'PT5M'
    windowSize: rule.window
    severity: 2
    scopes: [workspaceResourceId]
    criteria: {
      allOf: [
        {
          query: 'ContainerAppConsoleLogs | where ContainerName == "worker" | where ContainerGroupName startswith "${namePrefix}-${rule.feed}-" | extend m=parse_json(Log) | where m.event == "report_worker" | ${rule.filter}'
          timeAggregation: 'Count'
          operator: rule.operator
          threshold: rule.threshold
          failingPeriods: { numberOfEvaluationPeriods: 1, minFailingPeriodsToAlert: 1 }
        }
      ]
    }
    actions: { actionGroups: [actionGroupResourceId] }
  }
}]
