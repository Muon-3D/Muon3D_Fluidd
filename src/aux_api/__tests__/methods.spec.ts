/** @vitest-environment node */
import axios from 'axios'
import { expect, it } from 'vitest'
import * as api from '../api'

const clients = { ApApi: api.ApApi, WifiApi: api.WifiApi, DevModeApi: api.DevModeApi }

it.each(Object.entries(clients))('%s only generates operations used by Control', (name, Client) => {
  const methods = Object.getOwnPropertyNames(Client.prototype).filter(key => key !== 'constructor')
  const calls = {
    ApApi: ['apDownWifiApDownPost', 'apModifyWifiApModifyPost', 'apShowCredentialsWifiApShowGet',
      'apUpWifiApUpPost', 'wifiStatusWifiApDeviceStatusGet'],
    WifiApi: ['getDetailsWifiShowGet', 'wifiSavedWifiSavedGet', 'wifiConnectWifiConnectPost', 'wifiCurrentWifiCurrentGet',
      'wifiDeviceDownWifiDeviceDownPost', 'wifiDeviceUpWifiDeviceUpPost', 'wifiDisconnectWifiDisconnectPost',
      'wifiForgetWifiForgetDelete', 'wifiScanWifiScanGet', 'wifiStatusWifiDeviceStatusGet'],
    DevModeApi: ['getDevModeStatusDevModeGet', 'manualBackupDevModeBackupPost', 'refreshDevModeConfigDevModeRefreshPost']
  }
  expect(methods.sort()).toEqual(calls[name as keyof typeof clients].sort())
  expect(api).not.toHaveProperty(name + 'Factory')
})

it('keeps all request methods, paths and arguments on the supplied transport', async () => {
  const requests: string[] = []
  const client = axios.create({
    adapter: async config => {
      requests.push([config.method, config.url, config.data].filter(Boolean).join(' '))
      return { data: {}, status: 200, statusText: '', headers: {}, config }
    }
  })
  const ap = new api.ApApi(undefined, '', client)
  const wifi = new api.WifiApi(undefined, '', client)
  const dev = new api.DevModeApi(undefined, '', client)
  await ap.apDownWifiApDownPost()
  await ap.apModifyWifiApModifyPost({ ssid: '' })
  await ap.apShowCredentialsWifiApShowGet()
  await ap.apUpWifiApUpPost()
  await ap.wifiStatusWifiApDeviceStatusGet()
  await wifi.getDetailsWifiShowGet(' ')
  await wifi.wifiSavedWifiSavedGet()
  await wifi.wifiConnectWifiConnectPost({ ssid: '' })
  await wifi.wifiCurrentWifiCurrentGet(false)
  await wifi.wifiDeviceDownWifiDeviceDownPost()
  await wifi.wifiDeviceUpWifiDeviceUpPost()
  await wifi.wifiDisconnectWifiDisconnectPost()
  await wifi.wifiForgetWifiForgetDelete('&')
  await wifi.wifiScanWifiScanGet(true)
  await wifi.wifiStatusWifiDeviceStatusGet()
  await dev.getDevModeStatusDevModeGet()
  await dev.manualBackupDevModeBackupPost()
  await dev.refreshDevModeConfigDevModeRefreshPost()
  expect(requests).toEqual([
    'post /wifi/ap/down', 'post /wifi/ap/modify {"ssid":""}', 'get /wifi/ap/show', 'post /wifi/ap/up', 'get /wifi/ap/device/status',
    'get /wifi/show?ssid=+', 'get /wifi/saved', 'post /wifi/connect {"ssid":""}', 'get /wifi/current?update=false',
    'post /wifi/device/down', 'post /wifi/device/up', 'post /wifi/disconnect', 'delete /wifi/forget?ssid=%26',
    'get /wifi/scan?rescan=true', 'get /wifi/device/status',
    'get /dev_mode', 'post /dev_mode/backup', 'post /dev_mode/refresh'
  ])
})
