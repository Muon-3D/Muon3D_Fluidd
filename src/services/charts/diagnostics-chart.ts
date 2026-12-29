// Diagnostics draws lines in SVG. Only the bed mesh needs the WebGL surface renderer.
import { use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { DatasetComponent, DataZoomInsideComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'

use([LineChart, DatasetComponent, DataZoomInsideComponent, GridComponent, LegendComponent, TooltipComponent, SVGRenderer])

export { default } from 'vue-echarts'
