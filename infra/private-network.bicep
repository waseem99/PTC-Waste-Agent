targetScope = 'resourceGroup'

// Review template: existing, approved subnet and private DNS zones supplied by IT.
// No new public ingress or DNS-zone creation. Deploy only through authorized change.
param location string = resourceGroup().location
param namePrefix string
param endpointSubnetId string
param apiResourceId string
@description('Leave empty on the Jobs path. Function host endpoints will be omitted.')
param functionsResourceId string
param sqlServerResourceId string
param registryResourceId string
param storageResourceId string
param vaultResourceId string
@description('Existing private DNS zone resource IDs keyed by service.')
param dnsZoneIds object

var available = [
  { name: 'api', resourceId: apiResourceId, group: 'sites', dns: 'web' }
  { name: 'functions', resourceId: functionsResourceId, group: 'sites', dns: 'web' }
  { name: 'sql', resourceId: sqlServerResourceId, group: 'sqlServer', dns: 'sql' }
  { name: 'registry', resourceId: registryResourceId, group: 'registry', dns: 'registry' }
  { name: 'blob', resourceId: storageResourceId, group: 'blob', dns: 'blob' }
  { name: 'file', resourceId: storageResourceId, group: 'file', dns: 'file' }
  { name: 'queue', resourceId: storageResourceId, group: 'queue', dns: 'queue' }
  { name: 'table', resourceId: storageResourceId, group: 'table', dns: 'table' }
  { name: 'vault', resourceId: vaultResourceId, group: 'vault', dns: 'vault' }
]

var services = filter(available, service => !empty(functionsResourceId) || !contains(['functions', 'file', 'queue', 'table'], service.name))

resource endpoint 'Microsoft.Network/privateEndpoints@2024-01-01' = [for service in services: {
  name: '${namePrefix}-${service.name}-pe'
  location: location
  properties: {
    subnet: { id: endpointSubnetId }
    privateLinkServiceConnections: [
      {
        name: service.name
        properties: {
          privateLinkServiceId: service.resourceId
          groupIds: [service.group]
        }
      }
    ]
  }
}]

resource dns 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-01-01' = [for (service, i) in services: {
  parent: endpoint[i]
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: service.dns
        properties: {
          privateDnsZoneId: dnsZoneIds[service.dns]
        }
      }
    ]
  }
}]
