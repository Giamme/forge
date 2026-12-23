// How Rails is read: it finds a file by the names in it, with no word of it in the code, says in one word what a model
// has, and answers an address by the name of a controller.
import { describe, expect, it } from 'vitest'
import { singles } from '../../../internal/extensions/builtin/architecture/read/lang/rails.js'
import { deskOf, linksIn, readProject, waysOf } from './read-project.js'

const desk = await deskOf()
// from is what one file of a project leads to, and as what where it is nowhere a plain use.
const from = (path, files) => readProject(files).links.flatMap(({ from: own, to, at }) => (own !== path ? [] : at.some(([, kind]) => !kind) ? [to] : [`${to} ${at[0][1]}`])).sort()

describe('a name of Ruby', () => {
  it('is looked for in the modules around it, from the inside out', () => {
    const files = {
      'app/models/admin/orders/line.rb': 'class Admin::Orders::Line\nend\n',
      'app/models/admin/line.rb': 'class Admin::Line\nend\n',
      'app/models/line.rb': 'class Line\nend\n',
    }
    const seen = (code) => from('app/services/count.rb', { ...files, 'app/services/count.rb': code })
    expect(seen('module Admin\n  module Orders\n    class Count\n      def all = Line.new\n    end\n  end\nend\n')).toEqual(['app/models/admin/orders/line.rb'])
    expect(seen('module Admin\n  class Count\n    def all = Line.new\n  end\nend\n')).toEqual(['app/models/admin/line.rb'])
    // Orders is not opened by itself in class Admin::Orders::Count, and Ruby does not look in Admin.
    expect(seen('class Admin::Count\n  def all = Line.new\nend\n')).toEqual(['app/models/line.rb'])
    expect(seen('module Admin\n  class Count\n    def all = ::Line.new\n  end\nend\n')).toEqual(['app/models/line.rb'])
  })
  it('stands in the file Rails would load, whatever the project writes as one word', () => {
    const files = {
      'app/lib/activitypub/tag_manager.rb': 'class ActivityPub::TagManager\nend\n',
      'app/models/concerns/order/search.rb': 'module Order::Search\nend\n',
      'lib/limits.rb': 'module Limits\n  MAX = 4\nend\n',
      'app/services/send.rb': 'class Send\n  include Order::Search\n  def call = ActivityPub::TagManager.new.call(Limits::MAX)\nend\n',
    }
    expect(from('app/services/send.rb', files)).toEqual(['app/lib/activitypub/tag_manager.rb', 'app/models/concerns/order/search.rb', 'lib/limits.rb'])
  })
  it('is found where the file says so, but not where it only adds to a class of others', () => {
    const files = {
      'app/lib/errors.rb': 'module Shop\n  class NotFound < StandardError\n    def status = 404\n  end\nend\n',
      'lib/core_ext/order.rb': 'class Basket\n  def add = 1\nend\n',
      'config/initializers/redis.rb': 'class Redis\n  def ping = 1\nend\n',
      'spec/support/fake.rb': 'class FakePay\n  def call = 1\nend\n',
      'app/services/find.rb': 'module Shop\n  class Find\n    def call\n      raise NotFound if Basket.new.add && Redis.new.ping\n      FakePay.new\n    end\n  end\nend\n',
      'spec/find_spec.rb': 'describe Shop::Find do\n  it { FakePay.new }\nend\n',
    }
    expect(from('app/services/find.rb', files)).toEqual(['app/lib/errors.rb'])
    // What the tests define is there for tests alone.
    expect(from('spec/find_spec.rb', files)).toEqual(['app/services/find.rb', 'spec/support/fake.rb'])
  })
  it('is no word of a text, but what a text fills in is code', () => {
    const files = { 'app/models/order.rb': 'class Order\nend\n', 'app/models/item.rb': 'class Item\nend\n', 'app/models/cart.rb': 'class Cart\nend\n', 'app/models/place.rb': 'class Place\nend\n' }
    const code = `class Tell
  ABOUT = 'Order now'
  def call
    puts "Your Item is here: #{Cart.first.name}"
    puts <<~WORDS
      Place your Order
    WORDS
    puts %w[Item Place].inspect
    log(Order: 1)
  end
end
`
    expect(from('app/services/tell.rb', { ...files, 'app/services/tell.rb': code })).toEqual(['app/models/cart.rb'])
  })
  it('in a text of its own speaks of that class', () => {
    const files = { 'app/models/bot/helper.rb': 'class Bot::Helper\nend\n', 'app/models/agent_bot.rb': 'class AgentBot\nend\n', 'app/models/user.rb': 'class User\nend\n' }
    const seen = (code) => from('app/services/tell.rb', { ...files, 'app/services/tell.rb': `class Tell\n  def call\n    ${code}\n  end\nend\n` })
    expect(seen("find(sender_type: 'Bot::Helper')")).toEqual(['app/models/bot/helper.rb name'])
    expect(seen("find(sender_type: 'User')")).toEqual(['app/models/user.rb name'])
    expect(seen("%w[AgentBot User].include?(type)")).toEqual(['app/models/agent_bot.rb name'])
    // User may be any word where nothing says that it is a type.
    expect(seen("puts 'User'")).toEqual([])
  })
})

// asked is what the functions of a file call, of all that a file of the project holds: ['Pay.call > Order.pay!'].
const asked = async (path, files) => {
  const deep = desk.deep(readProject(files))
  const one = await deep.one(path)
  const uses = one.things.flatMap(({ id }, i) => one.uses[i].filter(({ how, own }) => own === undefined && (how === 'call' || how === 'new')).map((use) => [id || one.through?.name, use]))
  await deep.led(uses.map(([, use]) => use))
  return uses.flatMap(([id, use]) => {
    const found = deep.leads(use)
    return found.sure && found.id ? [`${id} > ${found.id}`] : []
  })
}
// calling are the functions, and the pages, that call one of a file: ['app/services/pay.rb:3 Pay.call'].
const calling = async (path, id, files) => {
  const { by } = await desk.deep(readProject(files)).usersOf(path, id)
  return (by.get(id) ?? []).map((use) => `${use.path}:${use.line} ${use.id}`).sort()
}

describe('a call of Ruby', () => {
  const files = {
    'app/models/order.rb': `class Order < ApplicationRecord
  include Order::Paid
  belongs_to :customer
  belongs_to :payer, class_name: 'Customer'
  attr_accessor :note

  def close!
    customer.tell(:closed)
    payer&.tell(:closed)
  end
end

class Late < Order
  def wait = 1
end
`,
    'app/models/concerns/order/paid.rb': 'module Order::Paid\n  def pay! = 1\nend\n',
    'app/models/customer.rb': 'class Customer < ApplicationRecord\n  def tell(what) = 1\n\n  def note = 1\nend\n\nclass Guest\nend\n',
    'app/services/find_order.rb': 'class FindOrder\n  def call(id) = 1\nend\n\nclass Other\nend\n',
  }
  const calls = (code) => asked('app/services/pay.rb', { ...files, 'app/services/pay.rb': `class Pay\n  def call(order, current_customer)\n    ${code}\n  end\nend\n\nclass Many\nend\n` })
  it('goes to the class whose name stands before it, or what is said to be one', async () => {
    expect(await calls('@order = Order.find(params[:id])\n    @order.close!')).toEqual(['Pay.call > Order', 'Pay.call > Order.close!'].slice(1))
    expect(await calls('one = Order.where(id: ids(1)).first\n    one.close!')).toEqual(['Pay.call > Order.close!'])
    expect(await calls('Order.where(id: ids(1)).first&.close!')).toEqual(['Pay.call > Order.close!'])
    // By the habit of Ruby, where the file knows the class.
    expect(await calls('Order.count\n    order.close!')).toEqual(['Pay.call > Order.close!'])
    expect(await calls('Customer.count\n    current_customer.tell(:paid)')).toEqual(['Pay.call > Customer.tell'])
    expect(await calls('order.close!')).toEqual([])
  })
  it('goes to what a class includes, and on over what a model has', async () => {
    expect(await calls('Order.count\n    order.pay!')).toEqual(['Pay.call > Order::Paid.pay!'])
    expect(await calls('Order.count\n    order.payer.tell(:paid)')).toEqual(['Pay.call > Customer.tell'])
    expect(await asked('app/models/order.rb', files)).toEqual(['Order.close! > Customer.tell'])
  })
  it('is heard from there, also by those who ask a class that includes it, or one made after that', async () => {
    const users = (path, id, more) => calling(path, id, { ...files, ...more })
    const paid = ['app/models/concerns/order/paid.rb', 'Order::Paid.pay!']
    const more = {
      'app/services/pay.rb': 'class Pay\n  def call(id)\n    Order.find(id).pay!\n  end\nend\n',
      'app/services/pay_late.rb': 'class PayLate\n  def call\n    late = Late.first\n    late.pay!\n  end\nend\n',
      'app/services/other.rb': 'class PayOther\n  def call\n    Customer.first.pay!\n  end\nend\n',
    }
    expect(await users(...paid, more)).toEqual(['app/services/pay.rb:3 Pay.call', 'app/services/pay_late.rb:4 PayLate.call'])
    // Also where the model is used by more than are read.
    const crowd = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`app/jobs/a${i}.rb`, `class A${i}\n  def perform = Order.count\nend\n`]))
    expect(await users(...paid, { ...crowd, ...more })).toEqual(['app/services/pay.rb:3 Pay.call', 'app/services/pay_late.rb:4 PayLate.call'])
  })
  it('is none where something else is given, or a value is set', async () => {
    expect(await calls('order = FindOrder.new.call(1)\n    order.pay!')).toEqual(['Pay.call > FindOrder', 'Pay.call > FindOrder.call'])
    expect(await calls('FindOrder.new(at: now(1), by: all(2)).call(1)')).toEqual(['Pay.call > FindOrder', 'Pay.call > FindOrder.call'])
    expect(await calls("Customer.count\n    current_customer.note = 'x'\n    current_customer.note ||= 'y'")).toEqual([])
  })
})

describe('a helper of Rails', () => {
  const files = {
    'app/helpers/application_helper.rb': `module ApplicationHelper
  def display_name(order)
    [order.name, badge(order)].join
  end

  def badge(order) = order.id

  def title(words) = words
end
`,
    'app/helpers/orders_helper.rb': `module OrdersHelper
  def order_row(order, title)
    display_name(order) + title
  end
end
`,
    'app/controllers/application_controller.rb': `class ApplicationController
  helper_method :current_shop,
    :signed_in?

  def current_shop
    Shop.first
  end

  def signed_in? = true

  def not_said = 1
end
`,
    'app/controllers/orders_controller.rb': `class OrdersController < ApplicationController
  def show
    @row = helpers.order_row(@order, 1)
  end
end
`,
    'app/views/orders/show.html.haml': `%h1.title= title 'Order'
%p display_name is a word, and so is badge(order)
.badge{ title: display_name(@order) }
- badge = 1
= badge
= link_to current_shop.name, root_path if signed_in?
= not_said
`,
    'app/views/orders/_row.html.erb': `<li title="it's">display_name</li>
<%= title %> <%= order.display_name %> <%= t(:display_name) %>
<% orders.each do |order_row| %><%= order_row %><% end %>
<%= display_name order %>
`,
    'app/views/orders/index.json.jbuilder': 'json.name display_name(@order)\n',
  }
  it('is used by the pages that call it, by other helpers, and by who asks for it by name', () => {
    const links = readProject(files).links.flatMap(({ from: own, to, at }) => (to.includes('/helpers/') || to.includes('application_controller') ? [`${own} > ${to.split('/').at(-1)}: ${at.map(([line, , names = []]) => `${names.join()}:${line}`).join(' ')}`] : []))
    expect(links.sort()).toEqual([
      'app/controllers/orders_controller.rb > application_controller.rb: ApplicationController:1',
      'app/controllers/orders_controller.rb > orders_helper.rb: order_row:3',
      'app/helpers/orders_helper.rb > application_helper.rb: display_name:3',
      'app/views/orders/_row.html.erb > application_helper.rb: display_name:4',
      'app/views/orders/index.json.jbuilder > application_helper.rb: display_name:1',
      'app/views/orders/show.html.haml > application_controller.rb: current_shop:6 signed_in?:6',
      'app/views/orders/show.html.haml > application_helper.rb: title:1 display_name:3',
    ])
  })
  it('is told who calls it, on which line', async () => {
    expect(await calling('app/helpers/application_helper.rb', 'display_name', files)).toEqual(['app/helpers/orders_helper.rb:3 OrdersHelper.order_row', 'app/views/orders/_row.html.erb:4 text', 'app/views/orders/index.json.jbuilder:1 text', 'app/views/orders/show.html.haml:3 text'])
    expect(await calling('app/helpers/orders_helper.rb', 'OrdersHelper.order_row', files)).toEqual(['app/controllers/orders_controller.rb:3 OrdersController.show'])
    expect(await calling('app/controllers/application_controller.rb', 'signed_in?', files)).toEqual(['app/views/orders/show.html.haml:6 text'])
    expect(await asked('app/views/orders/show.html.haml', files)).toEqual(['text > title', 'text > display_name', 'text > current_shop', 'text > signed_in?'])
  })
})

describe('what a model of Rails says it has', () => {
  it('is another model, by the name it goes by or the one it is given', () => {
    const files = {
      'app/models/order.rb': `class Order < ApplicationRecord
  belongs_to :customer
  belongs_to :payer, class_name: 'Shop::Person'
  belongs_to :owner, polymorphic: true
  has_many :lines, dependent: :destroy
  has_many :statuses
  has_many :things, through: :lines, source: :product
end
`,
      'app/models/customer.rb': 'class Customer\nend\n',
      'app/models/owner.rb': 'class Owner\nend\n',
      'app/models/line.rb': 'class Line\nend\n',
      'app/models/status.rb': 'class Status\nend\n',
      'app/models/product.rb': 'class Product\nend\n',
      'app/models/thing.rb': 'class Thing\nend\n',
      'app/models/shop/person.rb': 'class Shop::Person\nend\n',
    }
    expect(from('app/models/order.rb', files).map((one) => one.replace('app/models/', ''))).toEqual(['customer.rb near', 'line.rb near', 'product.rb near', 'shop/person.rb', 'status.rb near'])
  })
  it.each([
    ['orders', 'order'],
    ['statuses', 'status'],
    ['invites', 'invite'],
    ['addresses', 'address'],
    ['houses', 'house'],
    ['caches', 'cache'],
    ['stories', 'story'],
    ['movies', 'movie'],
    ['shelves', 'shelf'],
    ['line_items', 'line_item'],
    ['shop_people', 'shop_person'],
    ['news', 'news'],
  ])('is one of many: of %s, %s', (many, one) => expect(singles(many)).toContain(one))
})

describe('an address of Rails', () => {
  const orders = 'class OrdersController < ApplicationController\n  def index; end\n  def show; end\nend\n'
  it('leads to the controller that answers it, also one of another part of the project', () => {
    const files = {
      'config/routes.rb': `Rails.application.routes.draw do
  resources :orders, only: [:index, :show]
  namespace :admin do
    resources :orders, only: :index
  end
  devise_for :users, controllers: {
    sessions: 'auth/sessions'
  }
  get '/bills', to: 'bills#index'
  get '/gone', to: 'gone#index'
end
`,
      'app/controllers/orders_controller.rb': orders,
      'app/controllers/admin/orders_controller.rb': orders.replace('Orders', 'Admin::Orders'),
      'app/controllers/auth/sessions_controller.rb': 'class Auth::SessionsController\nend\n',
      'enterprise/app/controllers/bills_controller.rb': 'class BillsController\n  def index; end\nend\n',
    }
    const state = readProject(files)
    expect(state.links.filter((one) => one.from === 'config/routes.rb').map(({ to, at }) => [to, at])).toEqual([
      ['app/controllers/orders_controller.rb', [[2, '']]],
      ['app/controllers/admin/orders_controller.rb', [[4, '']]],
      ['app/controllers/auth/sessions_controller.rb', [[7, '']]],
      ['enterprise/app/controllers/bills_controller.rb', [[9, '']]],
    ])
  })
  it('is told with what runs before it, but not what runs before others', async () => {
    const files = {
      'config/routes.rb': 'Rails.application.routes.draw do\n  resources :orders, only: [:index, :show]\nend\n',
      'db/schema.rb': 'ActiveRecord::Schema.define do\n  create_table "orders" do |t|\n  end\n  create_table "users" do |t|\n  end\nend\n',
      'app/models/order.rb': 'class Order < ApplicationRecord\nend\n',
      'app/models/user.rb': 'class User < ApplicationRecord\nend\n',
      'app/controllers/orders_controller.rb': `class OrdersController < ApplicationController
  before_action :find_user
  before_action :find_order, :count_it,
                only: [
                  :show
                ]
  after_action :count_it, except: %i[index show]

  def index
    count
  end

  def show; end

  private

  def count
    @count = Order.count
  end

  def find_user
    @user = User.find(session[:user])
  end

  def find_order
    @order = Order.find(params[:id])
  end

  def count_it
    @order.update!(seen: true)
    Rails.cache.delete('seen')
  end
end
`,
    }
    // What a helper does is told once, and nothing runs before the helpers themselves.
    expect(await waysOf(desk, files)).toEqual({
      'GET /orders': 'OrdersController.index > OrdersController.find_user READ users > OrdersController.count READ orders',
      'GET /orders/:id': 'OrdersController.show > OrdersController.find_user READ users > OrdersController.find_order READ orders > OrdersController.count_it WRITE orders',
    })
  })
})

describe('a model of Rails', () => {
  const files = {
    'config/routes.rb': "Rails.application.routes.draw do\n  get '/open', to: 'orders#open'\n  post '/pay', to: 'orders#pay'\nend\n",
    'db/schema.rb': 'ActiveRecord::Schema.define do\n  create_table "orders" do |t|\n  end\nend\n',
    'app/models/order.rb': `class Order < ApplicationRecord
  scope :open, -> { where(closed: false) }
  scope :late, -> do
    open.where('due < ?', Time.now)
  end

  def pay!
    update!(paid: true)
  end
end
`,
    'app/controllers/orders_controller.rb': 'class OrdersController\n  def open\n    @orders = Order.late\n  end\n\n  def pay\n    @order = Order.find(params[:id])\n    @order.pay!\n  end\nend\n',
  }
  it('reads and writes its own table where it names none', async () => {
    const table = readProject(files).wires.tables.get('order')
    expect(table.by.filter(([path]) => path === 'app/models/order.rb')).toEqual([
      ['app/models/order.rb', 2, 'READ'],
      ['app/models/order.rb', 8, 'WRITE'],
    ])
    expect(await waysOf(desk, files)).toEqual({
      'GET /open': 'OrdersController.open > Order.late READ orders > Order.open READ orders',
      'POST /pay': 'OrdersController.pay READ orders > Order.pay! WRITE orders',
    })
  })
  it('is written to wherever a record of it changes, by the name such a record goes by', () => {
    const written = (code) => {
      const state = readProject({ 'db/schema.rb': files['db/schema.rb'], 'app/services/pay.rb': `class Pay\n  def call(order, current_order)\n    ${code}\n  end\nend\n` })
      return state.wires.tables.get('order').by.map(([, , verb]) => verb)
    }
    expect(['current_order.update!(paid: true)', 'order&.discard!', 'order.save if late', 'order.update_columns(paid: 1)', '@order.destroy'].map(written)).toEqual(Array(5).fill(['WRITE']))
    // The key of a list, the name of a text, a value that is read, and a method of its own that says what it does itself.
    expect(['order.delete(:paid)', "t('order.destroy.done')", 'order.updated_at', 'order.update_totals_of(1)', 'order.save?'].map(written)).toEqual(Array(5).fill([]))
  })
  it('is not asked for its table by a word that is one of another', () => {
    const none = { 'app/models/cart.rb': "class Cart < ApplicationRecord\n  def save_all(others)\n    others.save!\n    @where = 1\n    find_by = 2\n  end\nend\n", 'db/schema.rb': 'ActiveRecord::Schema.define do\n  create_table "carts" do |t|\n  end\nend\n' }
    expect(readProject(none).wires.tables.get('cart').by).toEqual([])
    expect(linksIn(readProject(none))).toEqual([])
  })
})
